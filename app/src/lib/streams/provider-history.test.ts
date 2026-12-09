/**
 * Tests of which providers count as unreliable.
 * @module
 */

import { expect, it } from 'vitest';
import { ProviderHistory, UNRELIABLE_AFTER_FAILED_LOOKUPS } from './provider-history.ts';

it('marks a provider unreliable after two failed lookups in a row, until it answers', () => {
	expect(UNRELIABLE_AFTER_FAILED_LOOKUPS).toBe(2);
	const history = new ProviderHistory();
	expect(history.isUnreliable('Light')).toBe(false);
	history.record('Light', 'failed');
	expect(history.isUnreliable('Light')).toBe(false);
	history.record('Light', 'blocked');
	expect(history.isUnreliable('Light')).toBe(true);
	history.record('Light', 'notFound');
	expect(history.isUnreliable('Light')).toBe(false);
	history.record('Light', 'outdated');
	history.record('Light', 'failed');
	expect(history.isUnreliable('Light')).toBe(true);
	history.record('Light', 'available');
	expect(history.isUnreliable('Light')).toBe(false);
	expect(history.isUnreliable('Nebula')).toBe(false);
});
