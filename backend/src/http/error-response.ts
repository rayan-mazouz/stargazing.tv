/**
 * Error responses: `{ "error": { "code", "message" } }` with the code's status (from the room
 * protocol's frozen list), never cached.
 * @module
 */

import {
	HTTP_ERROR_STATUSES,
	type HttpErrorBody,
	type HttpErrorCode
} from '@stargazing/room-protocol';

/** The messages of every code, in English: for people reading a response, never parsed. */
const MESSAGES: Readonly<Record<HttpErrorCode, string>> = {
	notFound: 'No such route.',
	methodNotAllowed: 'This route does not take this method.',
	originNotAllowed: 'Requests are accepted from the stargazing.tv apps only.',
	unsupportedMediaType: 'The body must be JSON (Content-Type: application/json).',
	payloadTooLarge: 'The body is too large.',
	invalidRequest: 'The request is not valid.',
	rateLimited: 'Too many requests from this network: try again later.',
	roomCreationDisabled: 'Rooms cannot be created right now.',
	capacityExhausted: "Today's capacity is used up: rooms work again after midnight UTC.",
	noFreeCode: 'No free room code was found: try again.',
	internalError: 'Something failed on our side.'
};

/** The response refusing a request with `code`; `headers` adds to it (CORS, `Allow`, …). */
export function errorResponse(code: HttpErrorCode, headers: HeadersInit = {}): Response {
	const body: HttpErrorBody = { error: { code, message: MESSAGES[code] } };
	const response = Response.json(body, { status: HTTP_ERROR_STATUSES[code], headers });
	response.headers.set('Cache-Control', 'no-store');
	return response;
}
