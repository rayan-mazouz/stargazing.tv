/**
 * The room protocol's unit tests: plain TypeScript in Node, every test with at least one assertion.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		name: 'room-protocol',
		include: ['src/**/*.test.ts'],
		expect: { requireAssertions: true }
	}
});
