# Watch together

A room lets a few people watch the same movie or episode in sync, each on their own device,
through the backend ([The backend](backend.md)). All participants are equal: anyone can play,
pause, seek, or change the title, the episode, the provider or the speed, for everyone. This page
is the app's side; the messages are in `packages/room-protocol/`.

## The protocol

Every message is JSON, `{ type, ... }`, at most 16 KiB, validated on arrival on both sides
(`readParticipantMessage`, `readRoomMessage`); an invalid one is dropped and counted.

| From        | Message        | What it carries                                                                                                          |
| ----------- | -------------- | ------------------------------------------------------------------------------------------------------------------------ |
| participant | `join`         | The protocol version, the display name, and to come back after a drop, the id and rejoin token                           |
| participant | `request`      | A change: `play`, `pause` (at a position), `seek`, `speed`, `provider`, `firstProvider`, `media`, and its request number |
| participant | `clockSample`  | An id, to pair with its reply                                                                                            |
| participant | `status`       | Buffering, and the provider played                                                                                       |
| participant | `leave`        |                                                                                                                          |
| room        | `welcome`      | The participant's id and rejoin token, the room state, the participants                                                  |
| room        | `state`        | Each new room state, with its revision, who asked, the kind of change and its request's number                           |
| room        | `participants` | Who is in the room, in the order they joined, with their status                                                          |
| room        | `clockReply`   | The room's clock when the sample arrived                                                                                 |
| room        | `error`        | A frozen code, just before the room closes the socket (see [The backend](backend.md))                                    |

The **room state** is what plays (a movie or an episode, none until someone picks one), the
provider everyone plays, the speed, playing or paused, and the position at a moment of the room's
clock. Where playback should be at any moment follows from it (`expectedPosition`). A revised
state (in `welcome` and `state`) is either the room's first, at revision 0, which no request
made and which carries none of who asked, the kind of change and the request's number, or a later
one a request made, which carries all three; any other is refused as invalid, by the app as by
the room reading its own storage.

The keep-alive, `ping` answered `pong` by the Durable Object's auto-response, is outside the
protocol: neither side validates it as a message, nor counts it as invalid. The app sends one
every 20 s, and drops a socket once two in a row went unanswered (nothing at all arrived from the
room). It counts at each keep-alive rather than timing apart: in a hidden window, Chromium runs
timers at most once a minute, which delays the keep-alive and the check alike, so a reply that
comes after a late keep-alive is never mistaken for none.

Each `request` carries a **request number**, increasing for as long as the participant is in the
room (across its sockets), and the `state` a request made carries that number back. The room
applies one socket's requests in arrival order, so a state answering request `n` tells the
participant that every earlier request of its own was processed too, applied or changing nothing
(a request that changes nothing gets no state of its own: no extra message is ever sent). Only
the requests still unanswered when the socket drops may have been lost. Two cases make a processed
request look lost, which only costs a needless notice: its answer was lost in the drop, or it
changed nothing and no later request of the participant's was answered before the drop.

## Joining, dropping, coming back

`RoomConnection` (`together/socket/`) opens the socket, joins, and after a drop opens it again
with growing waits (1 s, doubled each failure, at most 30 s, with a random fifth either way so a
room's participants don't all return at once), rejoining as the same participant with its token.
A refused rejoin (the room forgot the participant) joins again as a new one. Some refusals end
the room for this participant (`roomNotFound`, `roomFull`, `versionMismatch`,
`capacityExhausted`, `roomEnded`, `replaced`, and any code this version doesn't know); the
network's limit waits a minute; the others are retried. A first connection that fails three
times counts as unreachable. While the connection is down, the user's actions apply to their own
player only; the `welcome` on rejoining brings the room's state back.

Starting a room creates it (`POST /v0/rooms`), then joins it like any invite. Joining always ends
with a press (Join), so the shells may start media without another gesture. Join and Start are off
(and say so) while a room is being created or joined; of two joins at once all the same (an
invite link opened meanwhile), or a join and a leave, only the latest ends in a room: the room
loads on demand, and a join superseded meanwhile never connects. The display name is a
library setting, asked for the first time it is needed.

## The clock

Each participant estimates the room's clock (`together/clock/`): a burst of 5 samples when it
joins (250 ms apart), then one every 3 minutes. Each join, a rejoin included, starts a fresh
estimate: after the device slept, the samples taken before are off by the sleep's length. A
sample's offset assumes the reply was taken halfway through its round trip; the estimate is the
median over the 5 shortest round trips of the last 12 samples. Local times come from
`performance.timeOrigin + performance.now()`, so a change of the device's time never moves the
estimate.

## Playback sync

`RoomPlayback` (`together/playback/`) sits between the room and the player state class:

- **Commands.** While in a room, the player state class sends the commands that change playback
  for everyone (play, pause, seek, speed, provider) to the room (`routeCommands`), whatever input
  they came from (controls, keys, the Media Session). Each applies at once on this player
  (through the player's `apply…` methods) and goes to the room as a request; a quick run of seeks
  sends only its last, with that seek's target. The app keeps the room's request budget
  (`REQUEST_RATE` in the room protocol, less a reserve of 2 for the network's delays): beyond it,
  requests are held back and sent as soon as it allows (timed on the monotonic clock, so a clock
  set back holds nothing), so the room never closes the socket for ordinary use. Only the latest
  intent of each kind is held: a new seek replaces the one held, a play or a pause the held play
  or pause, a speed or a provider the held one, and goes last, so the room ends where the user's
  last commands left the player (play and pause pressed again and again send only the last press,
  without flipping the room for everyone). Another movie or episode replaces everything held, as
  it starts afresh; and once the room plays another movie or episode than the one a held request
  was meant for (a seek or a pause carries only a position), that request is dropped, overtaken
  rather than lost. Play always asks (outside a local pause), even when the room's last state
  plays: the user's pause may still be on its way, and the room makes no state of a play while it
  plays. The room's states come back through the same `apply…` methods, so they are never
  mistaken for the user's. Until the room sends the state that follows the user's seek (one this
  participant's seek made), the room's position is behind the user's choice: the drift isn't
  corrected, and the room's states apply all but their position, so the seek is never undone on
  its way (a pause made just before it included). Rejoining ends the wait: the room's state then
  is the room's as of now. While the player switches to the room's movie or episode (below), it
  plays none, and the user's commands reach nothing the room plays: nothing goes to the room. A
  pause, or the picture-in-picture window closing, becomes a local pause while the room plays, so
  the room's opens paused (with "Catch up"), and play ends it; seeks and speeds are dropped,
  since they would apply to a position the user hasn't seen. A request held for the movie or
  episode the room left, or a seek's request still waiting, is dropped with it.
- **States.** Only a state newer than the last applied counts (its revision). Everyone always
  plays the room's movie or episode. An open player that holds another (the room changed it, or
  rejoining finds the user's own change lost) switches to it in place, wherever it shows
  (`NowPlaying.switchTo`): on the player's page, or in picture-in-picture while the user browses
  another page, which stays shown. The one playing stops at once and the player says it loads the
  room's; its watch item loads through the same loader as the player's pages
  (`load-watch-item.ts`), into the same `<video>` element, so the picture-in-picture window stays
  open (desktop's, which Chromium keeps on the element, and Android's activity's). On the
  player's page, the page follows
  once the item loaded (replacing it in the history), and opens nothing again (a switch that
  began before that page arrived keeps loading, and its own page follows). The page never follows
  while the user's own navigation (Back, a link) is under way (`WatchChoices.navigating`): the
  page it reaches decides (another page leaves the player, or keeps it in picture-in-picture),
  and only if it is cancelled does the page follow (as it is when Back or Forward to a fragment's
  entry, the skip link's, drops it: SvelteKit then goes idle without `afterNavigate`, which the
  root layout sees in its `navigating` state). Such an entry can drop the navigation to the page
  following, too: it then follows again, while the player's page shows and the switch's movie or
  episode is still open (a newer switch follows on its own). One that can't load (the catalog
  failing) shows why over the player, with "Try again", and the room's bar says so away from the
  player, as it does when no stream plays (none found, or placeholders only); the player never
  goes back to the one before, and the room's next change of movie or episode, or "Try again",
  tries again. The room going away (left, or ended) leaves the player playing, unless what it
  holds loads only for the room, whatever the user's content filters and the unaired rule: a
  switch loading, failed, or open while the player's page hasn't reached it yet (its page on the
  way, or waiting for the user's navigation), or a movie or episode open that the user browsing
  on their own doesn't see, judged as the room goes away with the content filters and the day as
  they are then, which may have changed since it loaded (its watch item keeps its title's date
  and flags, and for an episode its air date and season: the specials only while "Show specials"
  is on). The player then closes, so "Back to tab" never leads to a page that can't load: the
  player's page gives way to its title's page (never reopening the one it showed), or to the home
  page when that title is hidden from the user too, once any navigation of the user's under way
  is over (the page it reaches decides), and the picture-in-picture window closes. A switch whose
  page the user left before it arrived is open like any other: it plays on if the user sees it.
  The room's page opened with the player closed (below) that arrives once the room went away
  gives way the same, if only the room could load it: out of a room, nothing the user doesn't see
  opens. The Android activity's picture-in-picture follows the same rules: a switch in place keeps
  the activity in picture-in-picture, the room going away closing the player closes its window
  (the activity goes to the background), and closing the window pauses, as a pause the player
  didn't command (see [the player](player.md)). With the player
  closed, the room changing its movie or episode (or the one it plays when the participant first
  joins) opens its player's page. The app's own page changes for the room (following a switch,
  leaving the player's page as the room goes away, opening the room's page) all wait for the
  user's navigation under way, whose page decides, and are made only if it is cancelled (or
  dropped, as above), the room still there (the room going away drops the room's page waiting);
  "Back to tab" in picture-in-picture, the user's own action, goes to the player's page at once.
  Either way, the player asks the room where to start (`NowPlaying`'s room hook): the room's
  position now, paused if the room is or a local pause holds. On the one the player plays, the
  room's provider, speed and playing or paused are applied, then the drift is corrected. A
  participant who closed the player and browses isn't pulled back by the others' play, pause,
  seek or speed (nor by rejoining a room that plays the same): they are recorded, for "Back to
  the player" or "Catch up". A movie or episode the user chooses (Play or Resume on a title, an
  episode, the next episode, the player's episode list) is asked of the room, from its start, and
  counts as the room's while that request is on its way, so the others' changes made before it
  don't switch the player back. Only a choice asks, with one exception: a player's page reached
  otherwise while the room plays nothing loads, and asks the room to play it. A player's page
  reached otherwise (Forward to a page the room has left, which picture-in-picture or a failed
  switch leaves in the history; Back never goes to a player's page, see `history-back.ts`) while the room plays another redirects, before its `load`
  function loads anything (`watch-redirect.ts`), to the page of the one the user asked the room
  for, while that request is on its way, otherwise of the room's movie or episode, and the player
  plays on. The page the room has left never loads: it would load as the user browses, and their
  content filters, or a failing network, would turn it into the error page. Whether a navigation
  is a choice is known as it starts (`watch-choice.ts`): a link, the app's start, or the app's
  navigation for a choice (`WatchChoices.choose`); history and the app's own navigations
  (`WatchChoices.follow`) never are, and the error page's "Try again" repeats the failed
  navigation's choice (`WatchChoices.retry`). SvelteKit calls no `beforeNavigate` for a
  navigation that starts while another is under way, so history is also told as the browser
  traverses it (a capturing `popstate` listener, for Back pressed twice quickly), and a link
  clicked meanwhile is known as one when its navigation ends (`afterNavigate`'s type, which a
  redirect keeps, so a page history gave way to stays no choice). A redirect during Forward
  leaves that history entry at its own address (SvelteKit writes the redirect's address
  only into a new or replaced entry): reached through history again, it redirects again while the
  room plays another; scroll and focus are what SvelteKit restores for that entry. A room's title
  and episode load whatever the user's content filters, "Show specials" and the unaired rule
  (`RoomAudience`). Another episode of the series the room plays, which a participant chooses for
  the room (the next episode, the player's episode list, the library's Resume), loads its series
  and season for the room too, whatever the user's content filters and "Show specials": anyone's
  press starts it for everyone, whatever their own settings. It must have aired, though: only the
  room's own episode was chosen by a participant, and the library's pick, or a time zone ahead of
  the others', could otherwise name an unaired one. A direct link to it loads as not found
  (`load-watch-item.ts`); the library's pick goes on with the first aired episode after it
  instead (`pickedEpisode`). The player's episode list and next episode of the room's series follow
  the same rule (`watch-item.ts`): the room's own episode shows in the list even unaired, the
  season's other unaired episodes, and an unaired next season, don't.
- **Drift**, at each `timeupdate`, against where the room says playback should be: under 0.3 s
  nothing; up to 2 s the rate is nudged 5 % around the room's speed until within 0.15 s; beyond,
  a seek. Not while buffering: the participant catches up once it plays again, and the room
  doesn't wait for it (its status shows it loading).
- **Status.** Each participant tells the room whether it is buffering and which provider it
  plays. Buffering counts once playback has waited for data for a second, so a quick seek, or a
  key held on seek, never reports it; and statuses are at least 2 s apart (the latest is sent
  when the interval ends), under the room's message budget whatever the player does.
- **The provider.** The first stream of a movie or episode sets the room's provider
  (`firstProvider`, ignored once the room has one). A participant whose stream of the room's
  provider fails falls back to another on its own, and is told that sync may be off; it tries the
  room's again only when the room picks another provider or the user picks one, never on each
  new state. A participant whose first stream started before the room's provider answered moves
  to it as soon as it does.
- **The local pause.** A pause the player didn't command (the system's) is the participant's own:
  never a request; the room plays on; states arriving meanwhile are recorded, a new movie or
  episode loads paused (switched to in place like any other), nothing resumes playback. "Catch
  up", or play, applies the room's latest state; play then asks the room to play only if it is
  paused, without a position (`local-pause.ts`).
- **In a room**, intros aren't skipped automatically and the next-episode card never counts down;
  it shows for everyone, and anyone's press starts the next episode for the room.

## The interface

- A title's page has **Watch together** (outside a room), which starts a room and opens the
  player; the player has the same button, which makes what plays the room's, and in a room, the
  room's panel. The panel closes when the room goes away (Leave, or the room ending), and the
  focus goes to the button that starts a room in its place.
- `/together` shows the room the user is in (its code, the invite link with its QR code, who is
  in it, Leave) or the form that joins one; `/together/{code}` is where invite links land (the
  shells' deep links open it).
- Over the player: loading the room's movie or episode, or why it can't, with "Try again";
  paused out of sync with "Catch up", reconnecting, sync may be off, and once
  out of the room, what went wrong (the room ended, refused the participant, or couldn't be
  created), which the player's page (covering the window) would otherwise hide. In the
  app's frame away from the player: a bar back to the room (saying, through its live region,
  when the player in picture-in-picture can't load or play what the room plays), and what went
  wrong.
- Notices of what others change ("Alex paused"), who joins and leaves, and the connection (a
  change of the user's that the room couldn't store or dropped for a spent budget, which the
  room's `unavailable` or `tooManyMessages` says, or one still held back for the budget as the
  connection dropped, is lost: one notice says so as the participant rejoins, in place of "Back
  in the room"; a request the app sent on its own, lost the same way, needs no word), show at the
  bottom for a few seconds and are announced through a live region. The last three are kept, one
  below the other, so notices that come together all show and are all read; those who join (or
  leave) at once are named in one notice ("Sam and Kim joined"), and back in the room after a
  drop, who came and went meanwhile is said too. A change of the user's is one of their commands,
  or a movie or episode they open; the app's own are the first stream's provider and what the
  player plays, offered to a room that plays nothing on joining.
- In a room, the Back that would leave the player's page, or the app (Android's Back from the
  home page), asks first; confirming leaves the room, then goes on.

## Tests

Unit tests cover the clock estimator, drift correction (at speeds other than 1), the local
pause's rules, the connection (joining, the keep-alive, refusals, reconnection, rejoining,
leaving), the room's playback on the real player state class and `NowPlaying` with a fake video
(the switch in place, in picture-in-picture or with the page following once, never while the
user's navigation is under way, a switch that can't load, the room going away during one or on
what the user doesn't see, and the commands during a switch), which navigations are the user's
choice and when the user's navigation is under way, and what a
participant sends while playback moves (a key held on seek, buffering, the status interval, the
user's seek against a room whose clock is known). The backend's
tests cover the room's side. The end-to-end suite (`app/tests/together.e2e.ts`) runs two and three
participants, each its own app, against the local backend in `wrangler dev`: starting and joining
(by code and from the invite link's page), every kind of change from each participant, a dropped
connection and its rejoin, leaving, and a pause the player didn't command
([Tooling](tooling.md#end-to-end-tests)).
