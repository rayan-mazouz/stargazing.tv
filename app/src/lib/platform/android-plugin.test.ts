/**
 * Tests of loading our Android plugin: Capacitor's plugin answers every property with a native
 * call, `then` included, so the plugin must reach its callers without settling a promise itself.
 * @module
 */

import { describe, expect, it, vi } from 'vitest';
import { androidShellPlugin } from './android-plugin.ts';

/** Capacitor's plugin as the Android app has it: each property a native call, `then` unknown. */
function nativePlugin(): object {
	return new Proxy(
		{},
		{
			get: (_target, property) => () => {
				if (property === 'then') throw new Error('"Shell.then()" is not implemented on android');
				return Promise.resolve(String(property));
			}
		}
	);
}

vi.mock('@capacitor/core', () => ({
	Capacitor: { getPlatform: () => 'android' },
	registerPlugin: () => nativePlugin()
}));

describe('androidShellPlugin', () => {
	it('hands over the native plugin without calling its `then`', async () => {
		const plugin = await androidShellPlugin();
		expect(await plugin?.shell.clearTrailerData()).toBe('clearTrailerData');
	});
});
