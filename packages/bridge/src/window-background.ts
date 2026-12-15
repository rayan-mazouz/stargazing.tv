/**
 * The window background message: the app tells the desktop shell the page background of the
 * colour theme and light or dark theme in effect, so what the window shows while it resizes
 * matches the page.
 * @module
 */

import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';

/** An opaque sRGB colour as Electron takes it: `#rrggbb`, lowercase. */
export const windowBackgroundSchema = v.pipe(v.string(), v.regex(/^#[0-9a-f]{6}$/));

/** Preload to main: paint the window's background in `colour`. */
export const windowBackgroundMessageSchema = v.strictObject({
	type: v.literal('windowBackground'),
	version: bridgeVersionSchema,
	colour: windowBackgroundSchema
});

/** A validated {@link windowBackgroundMessageSchema} message. */
export type WindowBackgroundMessage = v.InferOutput<typeof windowBackgroundMessageSchema>;
