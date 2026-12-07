/**
 * Tests of the permissions the page gets.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { isPermissionGranted } from './permissions.ts';

describe('isPermissionGranted', () => {
	it('grants fullscreen and the screen wake lock', () => {
		expect(isPermissionGranted('fullscreen')).toBe(true);
		expect(isPermissionGranted('screen-wake-lock')).toBe(true);
	});

	it.each([
		'media',
		'geolocation',
		'notifications',
		'clipboard-read',
		'hid',
		'usb',
		'serial',
		'openExternal',
		'system-wake-lock',
		'display-capture',
		'unknown'
	])('refuses %s', (permission) => {
		expect(isPermissionGranted(permission)).toBe(false);
	});
});
