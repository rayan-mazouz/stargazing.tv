/**
 * The backend Worker's entry point (AGENTS.md, The backend): watch-together rooms only. Requests
 * go to the routes; each room is a `Room` Durable Object, exported here for the runtime.
 * @module
 */

import { handleRequest } from './http/routes.ts';

export { Room } from './rooms/room.ts';

export default {
	fetch: handleRequest
} satisfies ExportedHandler<Env>;
