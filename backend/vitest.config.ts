/**
 * The backend's tests, in the Workers runtime with real local Durable Objects (Cloudflare's Vitest
 * integration, from the local environment of `wrangler.jsonc`): the routes and every room rule
 * (`tests/`), and the pure rules beside their code (`src/**`). No test reaches the network.
 * @module
 */

import { cloudflareTest } from '@cloudflare/vitest-plugin';
import { defineConfig } from 'vitest/config';

export default defineConfig({
	plugins: [
		cloudflareTest({ wrangler: { configPath: './wrangler.jsonc' }, remoteBindings: false })
	],
	test: {
		name: 'backend',
		include: ['src/**/*.test.ts', 'tests/**/*.test.ts'],
		expect: { requireAssertions: true }
	}
});
