/**
 * Tests of the deep link messages' schemas.
 * @module
 */

import * as v from 'valibot';
import { describe, expect, it } from 'vitest';
import { BRIDGE_VERSION } from './contract.ts';
import { deepLinkMessageSchema, deepLinksReadyMessageSchema } from './deep-link.ts';

/** A deep link message to the room `code`. */
function linkTo(code: string): unknown {
	return { type: 'deepLink', version: 0, link: { destination: 'together', code } };
}

describe('deep link messages', () => {
	it('accepts a link to a room', () => {
		expect(v.is(deepLinkMessageSchema, linkTo('7KQ2M9XD'))).toBe(true);
	});

	it('refuses a code that is not canonical: the shell normalizes it first', () => {
		for (const code of ['7kq2m9xd', '7KQ2-M9XD', '7KQ2M9X', '7KQ2M9XU', '../../settings']) {
			expect(v.is(deepLinkMessageSchema, linkTo(code)), code).toBe(false);
		}
	});

	it('refuses unknown destinations and extra fields', () => {
		const unknownDestination = {
			type: 'deepLink',
			version: 0,
			link: { destination: 'title', code: '7KQ2M9XD' }
		};
		const extraField = {
			type: 'deepLink',
			version: 0,
			link: { destination: 'together', code: '7KQ2M9XD', url: 'x' }
		};
		expect(v.is(deepLinkMessageSchema, unknownDestination)).toBe(false);
		expect(v.is(deepLinkMessageSchema, extraField)).toBe(false);
	});

	it('refuses another version and names both versions', () => {
		const result = v.safeParse(deepLinksReadyMessageSchema, { type: 'deepLinksReady', version: 1 });
		expect(result.success).toBe(false);
		expect(result.issues?.[0].message).toBe('bridge version 1 is not the supported version 0');
		expect(BRIDGE_VERSION).toBe(0);
	});
});
