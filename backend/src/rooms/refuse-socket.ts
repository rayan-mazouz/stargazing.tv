/**
 * Refusing a room socket in a way a page can read (AGENTS.md, Errors the app can read): the socket
 * is opened, the reason sent as an `error` message, and the socket closed with the reason's close
 * code. Used by the Worker before reaching a room (rate limits, the day's capacity), and by a room
 * for a socket it never keeps (a room that doesn't exist).
 * @module
 */

import {
	encodeMessage,
	ROOM_ERROR_CLOSE_CODES,
	type RoomErrorCode
} from '@stargazing/room-protocol';

/** Says why on `socket`, then closes it with the reason's close code. */
export function closeWithError(socket: WebSocket, code: RoomErrorCode): void {
	try {
		socket.send(encodeMessage({ type: 'error', code }));
		socket.close(ROOM_ERROR_CLOSE_CODES[code], code);
	} catch {
		// Already closed by the other side: there is nobody left to tell.
	}
}

/** The upgrade response of a socket refused with `code`: opened, told why, then closed. */
export function refusedSocket(code: RoomErrorCode): Response {
	const pair = new WebSocketPair();
	const [client, server] = [pair[0], pair[1]];
	server.accept();
	closeWithError(server, code);
	return new Response(null, { status: 101, webSocket: client });
}
