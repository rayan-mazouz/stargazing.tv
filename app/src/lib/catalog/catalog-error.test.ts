/**
 * Tests of which catalog errors offer a retry.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { canRetry, type CatalogError } from './catalog-error.ts';

describe('canRetry', () => {
	it.each<[CatalogError, boolean]>([
		[{ kind: 'network' }, true],
		[{ kind: 'timeout' }, true],
		[{ kind: 'rateLimited' }, true],
		[{ kind: 'upstream', status: 500 }, true],
		[{ kind: 'upstream', status: 401 }, false],
		[{ kind: 'notFound' }, false],
		[{ kind: 'invalidResponse' }, false],
		[{ kind: 'aborted' }, false]
	])('%j: %s', (error, expected) => {
		expect(canRetry(error)).toBe(expected);
	});
});
