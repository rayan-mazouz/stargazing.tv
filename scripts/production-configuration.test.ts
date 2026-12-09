/**
 * Tests of the production configuration the scripts read: the app and the website name the same
 * download bucket, so the release recipe uploads where the website's links and the apps'
 * updates point.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { productionVariable } from './production-configuration.ts';

describe('the production configuration', () => {
	it('gives the app and the website the same download origin', () => {
		expect(productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN')).toBe(
			productionVariable('website', 'PUBLIC_DOWNLOAD_ORIGIN')
		);
	});
});
