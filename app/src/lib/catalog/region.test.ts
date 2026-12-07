/**
 * Tests of the user's region, read from their languages.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { regionFromLocales } from './region.ts';

describe('regionFromLocales', () => {
	it.each([
		[['fr-CA', 'en-US'], 'CA'],
		[['en-GB'], 'GB'],
		[['de'], 'DE'],
		[['ja'], 'JP'],
		[['es-419', 'en-GB'], 'GB'],
		[['not a tag', 'fr-FR'], 'FR'],
		[[], 'US']
	])('reads %j as %s', (locales, region) => {
		expect(regionFromLocales(locales)).toBe(region);
	});
});
