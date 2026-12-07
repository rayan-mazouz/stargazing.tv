/**
 * The room protocol shared by the app and the backend (and the website's invite page): room
 * codes for now; the room socket's messages join with watch together.
 * @module
 */

export {
	formatRoomCode,
	parseRoomCode,
	ROOM_CODE_ALPHABET,
	ROOM_CODE_GROUP_LENGTH,
	ROOM_CODE_LENGTH,
	roomCodeSchema,
	type RoomCode,
	type RoomCodeError,
	type RoomCodeResult
} from './room-code.ts';
