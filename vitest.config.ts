/**
 * Vitest configuration of the tests outside the app, which has its own: each workspace package
 * with tests (its own `vitest.config.ts`), and the repository's scripts (`scripts/**`, in Node).
 * `just test` runs it after the app's tests.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		projects: [
			'packages/*',
			{
				test: {
					name: 'scripts',
					environment: 'node',
					include: ['scripts/**/*.test.ts'],
					expect: { requireAssertions: true }
				}
			}
		]
	}
});
