/**
 * The desktop shell's unit tests, in Node: the main process's rules (the stream proxy, the `app`
 * scheme, navigation, permissions, deep links, the window state, IPC senders), which are written
 * apart from Electron's APIs so they run without it.
 * @module
 */

import { defineConfig } from 'vitest/config';

export default defineConfig({
	test: {
		name: 'desktop',
		include: ['src/**/*.test.ts'],
		environment: 'node',
		expect: { requireAssertions: true }
	}
});
