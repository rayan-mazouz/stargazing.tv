/**
 * The trailer message: the app asks the desktop shell to clear what YouTube's player left behind
 * (`AGENTS.md`, Privacy), when the trailer dialog opens (before its frame loads) and when it
 * closes, and waits for the shell to finish.
 * @module
 */

import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';

/** Preload to main: clear the trailer player's data, and answer once done. */
export const clearTrailerDataMessageSchema = v.strictObject({
	type: v.literal('clearTrailerData'),
	version: bridgeVersionSchema
});

/** A validated {@link clearTrailerDataMessageSchema} message. */
export type ClearTrailerDataMessage = v.InferOutput<typeof clearTrailerDataMessageSchema>;
