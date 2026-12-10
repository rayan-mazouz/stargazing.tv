/**
 * What the Worker's code uses of its environment (`wrangler.jsonc`): the variables, read by
 * `configuration.ts`, the rate limiting bindings, and the rooms' namespace, typed by the calls
 * made on it, so tests can stand in for the runtime's limits (the day's capacity spent).
 * @module
 */

/** A room's stub, as the Worker calls it. */
export interface RoomStub {
	/** Creates the room; `false` when its code is in use. */
	create(): Promise<boolean>;
	/** Hands the room a socket upgrade. */
	fetch(request: Request): Promise<Response>;
}

/** The rooms' Durable Object namespace, as the Worker calls it. */
export interface RoomNamespace {
	idFromName(name: string): DurableObjectId;
	get(id: DurableObjectId): RoomStub;
}

/** The Worker's environment. */
export interface BackendEnvironment {
	readonly ROOM_CREATION: unknown;
	readonly ALLOWED_ORIGINS: unknown;
	readonly ROOM_CREATION_LIMIT: RateLimit;
	readonly ROOM_SOCKET_LIMIT: RateLimit;
	readonly ROOMS: RoomNamespace;
}
