/**
 * Vitest configuration of the tests outside the app and the website, which have their own: the
 * desktop shell, the backend (in the Workers runtime) and each workspace package with tests (each
 * with its own `vitest.config.ts`), and the repository's scripts (`scripts/**`, in Node).
 * `just test` runs it after the app's tests.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		projects: [
			'desktop',
			'backend',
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
