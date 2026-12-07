/**
 * Tests of what `back` does first: an open dialog or menu closes before anything else, on Escape
 * by itself; Escape in a search field with text clears it; otherwise the app goes back.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { backStep } from './back-step.ts';

describe('backStep', () => {
	it('leaves Escape to an open dialog or menu, whatever has focus', () => {
		expect(backStep({ layerOpen: true, escapeKey: true, controlKeepsEscape: false })).toBe(
			'leaveKey'
		);
		expect(backStep({ layerOpen: true, escapeKey: true, controlKeepsEscape: true })).toBe(
			'leaveKey'
		);
	});

	it('sends an open dialog or menu the Escape it closes on for another Back', () => {
		expect(backStep({ layerOpen: true, escapeKey: false, controlKeepsEscape: false })).toBe(
			'closeLayer'
		);
		expect(backStep({ layerOpen: true, escapeKey: false, controlKeepsEscape: true })).toBe(
			'closeLayer'
		);
	});

	it('leaves Escape to a search field with text when nothing is open', () => {
		expect(backStep({ layerOpen: false, escapeKey: true, controlKeepsEscape: true })).toBe(
			'leaveKey'
		);
	});

	it('goes back when nothing is open and the focused control keeps no Escape', () => {
		expect(backStep({ layerOpen: false, escapeKey: true, controlKeepsEscape: false })).toBe(
			'goBack'
		);
		expect(backStep({ layerOpen: false, escapeKey: false, controlKeepsEscape: true })).toBe(
			'goBack'
		);
	});
});
