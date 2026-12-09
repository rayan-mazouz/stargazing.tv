/**
 * The backend's configuration, from the Worker's variables (`wrangler.jsonc`), validated: the
 * origins allowed to call it (the apps', and Vite's dev server locally) and the kill switch that
 * turns room creation off.
 * @module
 */

import * as v from 'valibot';

/** The validated configuration. */
export interface Configuration {
	/** The origins CORS and WebSocket upgrades accept. */
	readonly allowedOrigins: ReadonlySet<string>;
	/** Whether rooms can be created; `false` is the kill switch (rooms already open keep working). */
	readonly roomCreation: boolean;
}

const variablesSchema = v.object({
	ROOM_CREATION: v.picklist(['on', 'off']),
	ALLOWED_ORIGINS: v.pipe(v.string(), v.minLength(1))
});

/**
 * Reads the configuration from the Worker's variables. A missing or invalid value is a
 * deployment mistake: it throws, and the request fails as an internal error.
 */
export function readConfiguration(variables: {
	readonly ROOM_CREATION: unknown;
	readonly ALLOWED_ORIGINS: unknown;
}): Configuration {
	const result = v.parse(variablesSchema, variables);
	return {
		allowedOrigins: new Set(result.ALLOWED_ORIGINS.split(/\s+/u).filter((origin) => origin !== '')),
		roomCreation: result.ROOM_CREATION === 'on'
	};
}
