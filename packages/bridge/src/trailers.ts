/**
 * The trailer message: the app tells the desktop shell its trailer dialog closed, and the shell
 * clears what YouTube's player left behind (`AGENTS.md`, Privacy).
 * @module
 */

import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';

/** Preload to main: the trailer dialog closed, and YouTube's player with it. */
export const trailerClosedMessageSchema = v.strictObject({
	type: v.literal('trailerClosed'),
	version: bridgeVersionSchema
});

/** A validated {@link trailerClosedMessageSchema} message. */
export type TrailerClosedMessage = v.InferOutput<typeof trailerClosedMessageSchema>;
