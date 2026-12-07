/**
 * Deep links: the links that open the app on a given screen. The shell parses its own kind of
 * link (a `stargazing://` URL on desktop), validates it into a {@link DeepLink} and hands it to
 * the app, which validates it again with the same schema. A room code travels in its canonical
 * form (`@stargazing/room-protocol`).
 * @module
 */

import { roomCodeSchema } from '@stargazing/room-protocol';
import * as v from 'valibot';
import { bridgeVersionSchema } from './contract.ts';

/** A deep link: for now, only a watch-together room to join. */
export const deepLinkSchema = v.strictObject({
	destination: v.literal('together'),
	code: roomCodeSchema
});

/** A validated deep link. */
export type DeepLink = v.InferOutput<typeof deepLinkSchema>;

/** Preload to main: the page has loaded and can receive deep links. */
export const deepLinksReadyMessageSchema = v.strictObject({
	type: v.literal('deepLinksReady'),
	version: bridgeVersionSchema
});

/** A validated {@link deepLinksReadyMessageSchema} message. */
export type DeepLinksReadyMessage = v.InferOutput<typeof deepLinksReadyMessageSchema>;

/** Main to preload: a deep link for the app. */
export const deepLinkMessageSchema = v.strictObject({
	type: v.literal('deepLink'),
	version: bridgeVersionSchema,
	link: deepLinkSchema
});

/** A validated {@link deepLinkMessageSchema} message. */
export type DeepLinkMessage = v.InferOutput<typeof deepLinkMessageSchema>;
