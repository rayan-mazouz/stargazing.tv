# @stargazing/room-protocol

What the app, the backend and the website agree on about watch-together rooms. Today it holds
room codes; the room socket's messages join it with watch together (milestone M10).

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

## Using it

The package is TypeScript source, consumed directly by the bundlers of its users (Vite, and
wrangler for the backend): add `"@stargazing/room-protocol": "workspace:*"` and import from
`@stargazing/room-protocol`. It has no runtime dependency but Valibot, and uses no DOM, Node or
Workers API, so it runs in all three.

## Testing

`just test` runs its unit tests (`src/**/*.test.ts`, Vitest in Node); `just check` type-checks
it.
