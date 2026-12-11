/**
 * Tests of the debugging switches a packaged app refuses.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { refusedDebuggingSwitches } from './debugging-switches.ts';

/** A command line's `hasSwitch` holding exactly `switches`. */
const commandLine =
	(...switches: string[]) =>
	(name: string): boolean =>
		switches.includes(name);

describe('refusedDebuggingSwitches', () => {
	it('refuses the DevTools protocol over a port or pipes in a packaged app', () => {
		expect(refusedDebuggingSwitches(true, commandLine('remote-debugging-port'))).toEqual([
			'remote-debugging-port'
		]);
		expect(refusedDebuggingSwitches(true, commandLine('remote-debugging-pipe'))).toEqual([
			'remote-debugging-pipe'
		]);
		expect(
			refusedDebuggingSwitches(
				true,
				commandLine('remote-debugging-pipe', 'user-data-dir', 'remote-debugging-port')
			)
		).toEqual(['remote-debugging-port', 'remote-debugging-pipe']);
	});

	it('lets a packaged app start with other switches', () => {
		expect(refusedDebuggingSwitches(true, commandLine())).toEqual([]);
		expect(
			refusedDebuggingSwitches(true, commandLine('user-data-dir', 'remote-allow-origins'))
		).toEqual([]);
	});

	it('lets an unpackaged app be debugged', () => {
		expect(refusedDebuggingSwitches(false, commandLine('remote-debugging-port'))).toEqual([]);
		expect(refusedDebuggingSwitches(false, commandLine('remote-debugging-pipe'))).toEqual([]);
	});
});
