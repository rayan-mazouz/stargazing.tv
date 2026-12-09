/**
 * Tests of the production configuration the scripts read: the app and the website name the same
 * download bucket, so the release recipe uploads where the website's links and the apps'
 * updates point; the backend Worker's route is the app's backend host on the paths the rate
 * limiting rule counts, under the name the deploy looks for.
 * @module
 */

import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';
import { BACKEND_WORKER_NAME } from './backend-domain.ts';
import { BACKEND_PATH_PATTERN } from './backend-rate-limit-rule.ts';
import { productionVariable } from './production-configuration.ts';

const wrangler = readFileSync(new URL('../backend/wrangler.jsonc', import.meta.url), 'utf8');

describe('the production configuration', () => {
	it('gives the app and the website the same download origin', () => {
		expect(productionVariable('app', 'PUBLIC_DOWNLOAD_ORIGIN')).toBe(
			productionVariable('website', 'PUBLIC_DOWNLOAD_ORIGIN')
		);
	});

	it("routes the backend Worker on the app's backend host, on the rate limiting rule's paths", () => {
		const host = new URL(productionVariable('app', 'PUBLIC_BACKEND_ORIGIN')).hostname;
		const zone = host.split('.').slice(-2).join('.');
		expect(wrangler).toContain(
			`"routes": [{ "pattern": "${host}${BACKEND_PATH_PATTERN}", "zone_name": "${zone}" }]`
		);
		expect(wrangler).not.toContain('custom_domain');
		// The Worker's name, at the top (local) and in the production environment.
		expect(wrangler.split(`"name": "${BACKEND_WORKER_NAME}"`)).toHaveLength(3);
	});
});
