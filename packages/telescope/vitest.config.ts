/**
 * Vitest configuration of telescope's unit tests: `tests/*.test.ts`, in Node, offline (the
 * services are replaced by recorded fixtures and fakes). Global stubs and mocks are restored
 * after each test, and every test must make an assertion.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		name: 'telescope',
		environment: 'node',
		include: ['tests/**/*.test.ts'],
		expect: { requireAssertions: true },
		restoreMocks: true,
		unstubGlobals: true
	}
});
