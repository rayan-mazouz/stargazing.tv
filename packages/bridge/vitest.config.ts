/**
 * The bridge's unit tests: plain TypeScript in Node, every test with at least one assertion.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		name: 'bridge',
		include: ['src/**/*.test.ts'],
		expect: { requireAssertions: true }
	}
});
