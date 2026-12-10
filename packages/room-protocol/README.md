# @stargazing/room-protocol

What the app, the backend and the website agree on about watch-together rooms: room codes, the
backend's routes and their errors, the room socket's messages, the room state, display names,
the keep-alive and the limits both sides enforce. How rooms work:
[docs/architecture/backend.md](../../docs/architecture/backend.md) and
[docs/architecture/watch-together.md](../../docs/architecture/watch-together.md).

## Room codes

A room code is 8 symbols of [Crockford base32](https://www.crockford.com/base32.html) (40
random bits), drawn by the backend when it creates a room.

| Function                                                           | What it does                                                                                                                                                                                                               |
| ------------------------------------------------------------------ | -------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| `parseRoomCode(input)`                                             | Reads a typed or linked code: any case, dashes anywhere, `I` and `L` read as `1`, `O` as `0`. Returns `{ ok: true, value }` with the canonical `RoomCode`, or `{ ok: false, error }` (`invalidCharacter`, `invalidLength`) |
| `formatRoomCode(code)`                                             | The displayed form, in groups of four: `7KQ2-M9XD`                                                                                                                                                                         |
| `roomCodeSchema`                                                   | The Valibot schema of a `RoomCode` as messages carry it: the canonical form only                                                                                                                                           |
| `ROOM_CODE_ALPHABET`, `ROOM_CODE_LENGTH`, `ROOM_CODE_GROUP_LENGTH` | The alphabet, the 8 symbols, the groups of four                                                                                                                                                                            |

A `RoomCode` is canonical: upper case, no dashes. It is what the backend names the room's Durable
Object with, and what invite links carry (`https://stargazing.tv/together/{code}`).

## The rest

| Module            | What it holds                                                                                                                |
| ----------------- | ---------------------------------------------------------------------------------------------------------------------------- |
| `version.ts`      | `ROOM_PROTOCOL_VERSION` (every `join` carries it) and the routes' prefix, `/v0`                                              |
| `http.ts`         | The routes' paths, the reply to creating a room, the error body and its frozen codes                                         |
| `messages.ts`     | Every message's schema, and the readers each side uses (`readParticipantMessage`, `readRoomMessage`)                         |
| `room-state.ts`   | The room state (what plays and where, at a moment of the room's clock) and `expectedPosition`                                |
| `room-errors.ts`  | Why a socket is refused or closed: frozen codes and close codes (4000 to 4999); unknown codes read as `unknown`              |
| `display-name.ts` | Normalizing and validating display names (NFC, invisible characters removed, 1 to 32 characters)                             |
| `keep-alive.ts`   | The keep-alive outside the protocol (`ping`, answered `pong`), sent every 20 s; a participant is gone after 90 s without one |
| `limits.ts`       | 8 participants, 16 KiB messages, the furthest position                                                                       |

The codes of `http.ts` and `room-errors.ts` are frozen: an app installed long ago must read a
newer backend's refusals, so a value never changes or is reused, and their tests pin them.

## Using it

The package is TypeScript source, consumed directly by the bundlers of its users (Vite, and
wrangler for the backend): add `"@stargazing/room-protocol": "workspace:*"` and import from
`@stargazing/room-protocol`. It has no runtime dependency but Valibot, and uses no DOM, Node or
Workers API, so it runs in all three.

## Testing

`just test` runs its unit tests (`src/**/*.test.ts`, Vitest in Node); `just check` type-checks
it.
