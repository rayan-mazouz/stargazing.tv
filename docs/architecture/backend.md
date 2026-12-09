# The backend

One Cloudflare Worker (`backend/`), for watch-together rooms only, with one `Room` Durable Object
per room. It stores nothing outside the rooms, serves no pages and logs nothing about requests.
The room protocol it speaks is in `packages/room-protocol/`, shared with the app; how the app
uses it is in [Watch together](watch-together.md).

## Routes

Everything is under the protocol's version prefix, `/v0/`. In production, the Worker runs on
nothing else: other paths of its host never reach it (see Environments and deploys).

| Route                         | What it does                                                            |
| ----------------------------- | ----------------------------------------------------------------------- |
| `POST /v0/rooms`              | Creates a room; the body is `{}`; answers `201 { "code": "7KQ2M9XD" }`  |
| `OPTIONS /v0/rooms`           | The apps' CORS preflight: `POST`, `Content-Type` only, kept two hours   |
| `GET /v0/rooms/{code}/socket` | The room's WebSocket, routed to its Durable Object (`idFromName(code)`) |
| anything else                 | `404 notFound`; a known path with another method is `405`, with `Allow` |

- **Origins.** Only the apps' origins are accepted: `app://stargazing` (desktop) and
  `https://localhost` (Android), plus Vite's dev server (`http://localhost:5173`) in the local
  environment. A request from any other origin, or without one, is refused with `403
originNotAllowed` and no CORS headers; WebSocket upgrades are checked the same way.
- **Responses.** Every response carries `Cache-Control: no-store`, and for the apps' origins the
  CORS headers, errors included, so the app can read every refusal. Errors are
  `{ "error": { "code", "message" } }`.
- **Bodies.** A body must be declared as JSON, and is refused before it is parsed when it is over
  1 KiB (by its `Content-Length`, or as soon as more arrives).

### HTTP error codes

Frozen: an app installed long ago reads them, so a code never changes meaning and a new case gets
a new code (`HTTP_ERROR_STATUSES` in `packages/room-protocol/src/http.ts`, pinned by its tests).

| Code                   | Status | When                                                            |
| ---------------------- | ------ | --------------------------------------------------------------- |
| `notFound`             | 404    | No such route (another version's routes included)               |
| `methodNotAllowed`     | 405    | The route doesn't take this method                              |
| `originNotAllowed`     | 403    | Not from one of the apps                                        |
| `unsupportedMediaType` | 415    | The body isn't declared as JSON                                 |
| `payloadTooLarge`      | 413    | The body is over its limit                                      |
| `invalidRequest`       | 400    | The body isn't `{}`, or the socket route without an upgrade     |
| `rateLimited`          | 429    | Too many rooms from this network (it may again within a minute) |
| `roomCreationDisabled` | 503    | The kill switch is on                                           |
| `capacityExhausted`    | 503    | The day's Durable Objects allowance is spent                    |
| `noFreeCode`           | 503    | Five drawn codes were all in use                                |
| `internalError`        | 500    | Anything else                                                   |

## Refusing a socket

A page can't read why a WebSocket was refused before it opened, so every refusal opens the socket
first, sends `{ "type": "error", "code" }` and closes it with that code's close code. The codes
and close codes are frozen the same way (`ROOM_ERROR_CLOSE_CODES`, pinned by its tests): an old
app reading a newer backend's refusal must still understand it, and the `/v0/` socket route is
kept, once later versions exist, to tell `/v0/` apps to update (`versionMismatch`).

| Code                | Close | Sent by | When                                                                        |
| ------------------- | ----- | ------- | --------------------------------------------------------------------------- |
| `roomNotFound`      | 4000  | both    | The code was never a room's, or the room ended                              |
| `roomFull`          | 4001  | room    | 8 participants are in it                                                    |
| `versionMismatch`   | 4002  | room    | The `join` carries another protocol version                                 |
| `rateLimited`       | 4003  | Worker  | Too many sockets from this network                                          |
| `capacityExhausted` | 4004  | both    | The day's Durable Objects allowance is spent                                |
| `roomEnded`         | 4005  | room    | The room ended (empty for a minute, or 24 hours old)                        |
| `rejoinRefused`     | 4006  | room    | The rejoin token doesn't match                                              |
| `invalidMessages`   | 4007  | room    | 10 invalid messages on this socket                                          |
| `tooManyMessages`   | 4008  | room    | A budget is spent: the socket's messages or requests, or the room's changes |
| `joinTimeout`       | 4009  | room    | No `join` within 30 s                                                       |
| `presenceTimeout`   | 4010  | room    | No keep-alive for 90 s                                                      |
| `replaced`          | 4011  | room    | The same participant rejoined on another socket                             |
| `unavailable`       | 4012  | both    | The room couldn't be reached, or couldn't store                             |

A room that doesn't exist refuses without writing anything: the object reads its (empty) storage
and answers.

## The Room Durable Object

A SQLite-backed class (`new_sqlite_classes` in `wrangler.jsonc`'s migration), using the WebSocket
Hibernation API: an idle room is evicted from memory and costs no duration.

- **Storage**: `life` (created at, ends at, the last time a participant was connected, whether one
  is), `state` (the room state with its revision, who changed it and how, and what is left of the
  room's change budget, in the same row), and one
  `participant:{id}` per participant it knows (display name, rejoin token, last join), at most 32,
  the oldest gone ones forgotten. Each is validated when it is read back; a room whose records
  can't be read ends.
- **Attachments** (each socket's, which survive hibernation): when it connected, and once it
  joined, its participant (id, display name, buffering, provider) and when it joined (the order
  of the participants). The count of its invalid messages too.
- **Keep-alive**: the socket's `ping` is answered `pong` by `setWebSocketAutoResponse`, which
  neither wakes the room nor runs our code; `getWebSocketAutoResponseTimestamp` tells the alarm
  when each participant last sent one. The app sends one every 20 s; the room counts a participant
  gone after 90 s without one. The margin is for hidden windows: Chromium (Electron included)
  runs a hidden page's timers at most once a minute after a few minutes, so a hidden participant's
  keep-alives arrive at least once a minute. (Turning Electron's `backgroundThrottling` off instead
  would also freeze the Page Visibility API, which the app saves progress and backups on.)
- **Joining** (`join`): a new participant gets a random id (`crypto.randomUUID`) and a rejoin
  token (32 bytes of `crypto.getRandomValues`, base64url); a returning one sends its id and token,
  compared with `crypto.subtle.timingSafeEqual`, and once its join is stored, any other socket it
  still has is closed (`replaced`: should the write fail, it keeps the one it had). The room then sends `welcome` (the id, the token, the state, the participants) and
  the new `participants` to everyone else.
- **Requests** are applied in arrival order, from where playback stands when each arrives
  (`room-changes.ts`), each new state stored and sent to everyone with the next revision, the
  participant who asked, the kind of change and the request's number (chosen by the participant,
  echoed as is: it tells the participant this request and every earlier one of its socket were
  processed). A request that changes nothing (a play while playing, a `firstProvider` once the
  room has a provider) sends nothing; the next state the participant's requests make answers it.
- **Limits**: each message is at most 16 KiB (refused before it is parsed); 10 invalid messages
  close the socket. The keep-alive string is outside the protocol on both sides and never counted
  as invalid. Budgets (`budgets.ts`, token buckets: a burst, then one more each interval) keep
  valid traffic from spending the day's free allowances (see The free plan's budget); spending one
  closes the socket with `tooManyMessages`, so the change it carried is lost and the participant
  rejoins and follows the room (the app paces its requests to keep that from happening). Every budget outlives hibernation (a socket's in its attachment,
  the room's in its `state` row), so a room that goes quiet for a moment never gets a fresh one.

  | Budget              | Burst | Then         | Why this much                                                                                                                                                                                   |
  | ------------------- | ----- | ------------ | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
  | A socket's messages | 30    | 1 a second   | A join, its 5 clock samples, a status and the first requests fit the burst; the app then sends a status at most every 2 s, a clock sample every 3 minutes, and requests under their own budget  |
  | A socket's requests | 20    | 1 every 2 s  | The app keeps the same budget (`REQUEST_RATE`, shared through the room protocol) less a reserve for the network's delays, holding requests back beyond it, a held seek taking the latest target |
  | The room's changes  | 100   | 1 every 10 s | Only changes that are stored count (a request that changes nothing doesn't). A busy room of 8 makes a few dozen an hour; 100 cover everyone picking a title, its episode and a provider at once |

- **The alarm**, every minute from the room's creation to its end: closes sockets that never
  joined (30 s) and participants without keep-alives (90 s); ends the room 24 hours after its
  creation, or once nobody has been connected for 60 seconds (the last departure writes the time;
  a creator who never connects counts from the creation; sockets lost without a close event, as on
  a runtime restart, are noticed by the alarm, which then starts the minute; a socket still within
  its 30 s to join keeps the room, so its join finds it). Ending tells every
  socket `roomEnded`, closes it, and deletes the alarm and everything stored. A socket opening to
  a living room without an alarm (its scheduling failed), or any of its sockets closing, schedules
  the alarm again: every departure does, not only the last one out's, since a participant whose
  connection died without a close still looks connected and only the alarm's presence check
  frees its place. Until then, nothing checks presence: such a participant keeps its place until a
  socket of the room opens or closes (its own app reconnecting, someone joining or leaving), and
  the room ends at its 24 hours only once something wakes it.

## The kill switch

`ROOM_CREATION` in `wrangler.jsonc` (`"on"` or `"off"`, per environment) turns **room creation**
off: `POST /v0/rooms` answers `503 roomCreationDisabled`, and the app shows watch together as
unavailable. Rooms already open keep working until they end; no socket is refused for it.

Steps (no dashboard change): set `env.production.vars.ROOM_CREATION` to `"off"` in
`backend/wrangler.jsonc`, merge to `main`; CI deploys it. Set it back to `"on"` the same way.

Nothing warns before the free allowances run out: Cloudflare has no usage notification for the
free plan's daily Worker and Durable Object allowances (its notifications are for paid usage).
Running out is handled where it happens instead (see Capacity), and Cloudflare's analytics for
the Worker show whether usage is running away, which the kill switch then stops.

## Limits per network

Creating rooms and opening room sockets count per network through Cloudflare's rate limiting
binding (`ratelimits` in `wrangler.jsonc`): the client's IPv4 address, or the /56 of its IPv6
address. Home and hosted subscribers get a /56 or a /48, so keying on a /64 would let one of them
count as 256 networks or more; a mobile carrier gives each device its own /64, so a /56 groups at
most a few devices. The key is only counted by the binding, never stored or
logged. The binding's counters are per Cloudflare location and approximate, which is enough to
stop a flood or code guessing.

| Binding               | Limit                | Why this much                                                                                                                                                                                                                            |
| --------------------- | -------------------- | ---------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `ROOM_CREATION_LIMIT` | 5 rooms a minute     | A school or a mobile carrier puts many people behind one address, yet nobody creates more than a room or two a minute. A room created and never joined still costs about 7 rows written (its records, its alarms, its deletion)          |
| `ROOM_SOCKET_LIMIT`   | 120 sockets a minute | Each participant opens one socket, plus reconnections: a full room reconnecting at once is 8, so 120 covers many rooms behind one address. Guessing stays impractical: with a thousand rooms open, one guess in about a billion hits one |

The binding is generally available; Cloudflare's documentation lists no plan restriction for it.
Whether the free plan applies it is confirmed on the first production deploy.

## The rate limiting rule

The zone's one rate limiting rule (Security → WAF), which `just deploy` keeps in place
(`scripts/backend-rate-limit-rule.ts`, found by its fixed `ref`, rewritten when it differs, the
zone's other rules never touched), blocks an address that floods the backend before its requests
reach the Worker, whose requests are a daily free allowance. The free plan allows one such rule,
matching on the path only, counting requests per address (and Cloudflare location) over a fixed
10 s, and blocking for 10 s. Its figures, chosen so that no network of real users ever reaches
them and watch together never breaks:

| Setting | Value                                                     | Why                                                                                                                                                                                                                                                                                                                                        |
| ------- | --------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| Matches | `http.request.uri.path wildcard "/v0/*"`                  | The free plan can't match the host, and the website and the download bucket share the zone: the backend's version prefix is a path only the backend serves, and the only one its route runs the Worker on (see Environments and deploys). A later version adds its prefix to both while the backend still answers the older one            |
| Counts  | 300 requests in 10 s, per address and Cloudflare location | A room socket is one request (its messages are none). The backend's own limit admits 120 sockets a minute from a network, which could all come within 10 s, plus a few rooms and their preflights; 300 leaves room for dozens of devices behind one address (a school, a mobile carrier) retrying at once, each at most four times in 10 s |
| Blocks  | 10 s, Cloudflare's own `429`                              | The free plan's only timeout. The block carries no CORS headers, so an app behind a blocked address reads it as a network failure and says watch together is unavailable right now, then reconnects as usual                                                                                                                               |

It stops floods, not a slow drain: an address held just under it could still send the Worker far
more than its daily allowance, and the backend's own limits and budgets bound what such traffic
can do (see The free plan's budget). The deploy's token needs Zone › Zone WAF › Edit (README,
Setting up a new environment); a dry run (`node scripts/deploy-backend.ts --dry-run`) reports
what the rule needs without writing it.

## Capacity

When the day's Durable Objects allowance is spent (any of its requests, duration, rows read or
written), every call to a room throws an error saying so until midnight UTC. The Worker
recognizes it (`capacity.ts`) and answers `capacityExhausted` itself, as an HTTP error or a socket
refusal; the app says watch together is unavailable until the allowances reset, in the user's
time. When the Worker's own allowance is spent, Cloudflare answers without CORS headers, which
the app can't tell from a network failure: it says watch together is unavailable right now.

Inside a room, a write can fail the same way (rows written are the likeliest allowance to run
out). A join that can't be stored is refused with `capacityExhausted` (`unavailable` for any other
storage failure, which the app retries); a request that can't be stored closes every socket with
`capacityExhausted`, since the room can't keep its state any more, or for any other storage
failure only the requester's socket with `unavailable`: the change is lost; the participant
rejoins and follows the room, and the app tells the user, once back in it, that their change
didn't reach it. Writes the room can do without
(its life when the last participant leaves, forgetting old participants) are kept in memory and
written again later. The room's end stays recoverable, so display names and rejoin tokens are
deleted as soon as storage allows: the alarm schedules the next one before it writes anything
else, ending the room schedules one before it deletes anything (whatever ended it), an alarm that
finds the room already ended deletes whatever is left, and a socket opening to a room that is
over (past its 24 hours, or empty for a minute) ends it, as does a message past its 24 hours, in
case its alarm was lost. A message never ends a room as empty: whoever sent it is there, so a
socket opened just before the empty minute ended can still join.
When even scheduling the alarm fails, the alarm fails, and the runtime retries it a few times;
a socket opening to a living room that has no alarm, or any of its sockets closing (every
departure, not only the last one out's), schedules it again.

So everything is deleted when the room ends, with one exception, accepted by the owner: while
writes are refused (the day's storage-write allowance spent), the alarm can be lost past
Cloudflare's retries and nothing can be deleted, so a room's display names and rejoin tokens may
remain, a room that ends meanwhile included (its deletion is refused too, and its records then
read as a living room's, maybe still occupied). They are deleted once the room is woken again
after the allowance resets at midnight UTC and then ends: the next socket to that code ends a room
that is over, and otherwise brings the room back with its alarm, which ends it a minute after
everyone has left. A code nobody opens again keeps them.

## The free plan's budget

Estimate for one room-hour: 4 participants, each joining once and reconnecting once, about 30
changes, a burst of 5 clock samples at each join and one every 3 minutes after, a few buffering
statuses, and a keep-alive every 20 s (counted as incoming messages, to be safe).

| Allowance (free, per day)            | Per room-hour                                                                                          | Room-hours a day |
| ------------------------------------ | ------------------------------------------------------------------------------------------------------ | ---------------- |
| Worker requests: 100,000             | 1 creation + 1 preflight + 8 socket openings ≈ 10                                                      | ≈ 10,000         |
| Durable Object requests: 100,000     | 8 socket openings + 1 creation + 60 alarms + (720 keep-alives + ≈ 250 other messages) ÷ 20 ≈ 117       | **≈ 850**        |
| Durable Object duration: 13,000 GB-s | ≈ 400 wakes × ≈ 10 ms of handlers × 0.125 GB ≈ 0.5 GB-s (idle time awaiting hibernation is not billed) | ≈ 26,000         |
| SQLite rows written: 100,000         | 60 alarms (`setAlarm` is a row) + ≈ 30 states + ≈ 10 joins and departures ≈ 100                        | ≈ 1,000          |
| SQLite rows read: 5,000,000          | ≈ 400 wakes × ≈ 6 rows (life, state, known participants) ≈ 2,400                                       | ≈ 2,000          |
| Stored data: 5 GB                    | A few kilobytes per room, deleted at its end                                                           | —                |

Durable Object requests run out first, at roughly 850 room-hours a day, followed closely by rows
written; the minute alarm is about half of each. Each route's CPU time stays far under the 10 ms
limit: no route does more than parse a small JSON message and read or write a few rows.

What one network can spend with valid traffic alone, at the limits above:

- **A socket** at its message budget: 1 message a second, about 4,300 Durable Object requests a
  day (messages count 20 to a request); a full room of 8, about 35,000.
- **A room** at its change budget: about 8,700 rows written a day (100, then one every 10 s, for
  its 24 hours), whatever its participants send.
- **Room creation** at its limit: 5 rooms a minute, each about 7 rows written even if nobody joins,
  about 50,000 rows a day if kept up around the clock.

So spending a day's allowance takes a dozen rooms held at their budgets all day, or room creation
at its limit all day. Floods of requests are stopped before the Worker by the zone's rate limiting
rule (see The rate limiting rule); anything slower that still runs away shows in Cloudflare's
analytics, and the kill switch stops it.

## Privacy

The backend logs only its own errors (`log.ts`: the error's name and message), never request data:
no tokens, addresses, display names or room codes. Workers Logs and Logpush are off
(`wrangler.jsonc`); Cloudflare's aggregated analytics are the only measures. A room stores its
participants' display names and what it plays only while it lives, and deletes it all when it
ends (see Capacity for the one case where its deletion waits).

## Environments and deploys

`wrangler.jsonc`'s top level is the `local` environment (`wrangler dev`, which `just dev` starts
on port 8787, and the tests); `env.production` runs on `api.stargazing.tv`, on its version prefix
only: a zone route, `api.stargazing.tv/v0/*`. A request to any other path of the host never runs
the Worker, so it costs none of the day's 100,000 Worker requests (a custom domain would run the
Worker on every path, its `notFound` included), and the zone's rate limiting rule, which can't
match the host, counts the same paths the Worker serves. Everything under `/v0/` reaches the
Worker whatever its method or upgrade: the apps' CORS preflights and the room sockets included.

A route needs a proxied DNS record for its host, which Wrangler doesn't create. Ours is the
placeholder Cloudflare documents for hosts without an origin, `AAAA 100::`, proxied: a request
outside the route goes nowhere past Cloudflare, which answers with its own error page (`522`)
and nothing of ours.

`just deploy` (CI, on every merge to `main`, `scripts/deploy-backend.ts`) deploys the Worker with
its route, then keeps the host as it should be (`scripts/backend-domain.ts`): it removes a
Workers custom domain of ours left on the host (Wrangler never removes one, and it would keep
running the Worker on every path), waits for that domain's own DNS record to go (the host then
resolves nowhere for a few seconds, once), and creates or rewrites our record, found by its fixed
comment. A custom domain of another Worker, or another record at that name, stops the deploy,
untouched. It then keeps the zone's rate limiting rule in place, and deploys the website. A dry
run (`node scripts/deploy-backend.ts --dry-run`) reads and reports what it would change, and
writes nothing. The CI token's "Workers Scripts › Edit" (the Worker, and removing a custom
domain), "Workers Routes › Edit" (its route), "DNS › Edit" (its record) and "Zone WAF › Edit"
(the rule) permissions cover it (README, Setting up Cloudflare and CI from scratch).

## Tests

`just test` runs `backend/`'s tests in the Workers runtime with real local Durable Objects
(Cloudflare's Vitest integration): every route and what it refuses, and every room rule over real
sockets (joining and its refusals, requests and revisions, clock replies, statuses, rejoining,
leaving, the keep-alive, invalid messages, flooding, the budgets, hibernation and waking,
presence, the room's end). Time-dependent rules are tested by ageing the stored life and the
sockets' attachments, then running the alarm; the budgets, by stopping the clock the room reads
(Vitest's fake `Date`, which the Durable Objects share with the tests) and moving it on. The
per-network limits are tested through a stand-in for the binding that counts each key for as long
as it lives: the runtime's own starts counting again at each period of the wall clock, which a
test could cross. The pure rules (changes, lifetime, budgets, network keys, code drawing) have
unit tests beside their code.
