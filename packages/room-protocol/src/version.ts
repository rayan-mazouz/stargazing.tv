/**
 * The room protocol's version: every participant's `join` carries it, and the room refuses any
 * other with `versionMismatch` (AGENTS.md, Formats). The backend's routes carry the same version
 * in their path (`/v0/`).
 * @module
 */

/** The version of the room socket's messages this code speaks. */
export const ROOM_PROTOCOL_VERSION = 0;

/** The path prefix of the backend's routes for {@link ROOM_PROTOCOL_VERSION}. */
export const ROUTE_PREFIX = `/v${String(ROOM_PROTOCOL_VERSION)}`;
