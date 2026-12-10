/**
 * Tests of what the focused control keeps: the arrows a text field, a slider, a segmented
 * control or a menu use themselves, and Escape in a search field with text.
 * @module
 */

import { describe, expect, it } from 'vitest';
import type { Direction } from './actions.ts';
import { keepsDirection, keepsEscape, type FocusedControl } from './focused-control.ts';

const DIRECTIONS: readonly Direction[] = ['up', 'down', 'left', 'right'];

function kept(control: FocusedControl): Direction[] {
	return DIRECTIONS.filter((direction) => keepsDirection(control, direction));
}

function text(caretAtStart: boolean, caretAtEnd: boolean, multiline = false): FocusedControl {
	return { kind: 'text', caretAtStart, caretAtEnd, multiline, clearsOnEscape: false };
}

describe('keepsDirection', () => {
	it('lets focus leave a text field at either end of its text, and up or down', () => {
		expect(kept(text(true, true))).toEqual([]);
		expect(kept(text(true, false))).toEqual(['right']);
		expect(kept(text(false, true))).toEqual(['left']);
		expect(kept(text(false, false))).toEqual(['left', 'right']);
	});

	it('keeps up and down in a multiline field', () => {
		expect(kept(text(true, true, true))).toEqual(['up', 'down']);
	});

	it('keeps the arrows along a choice, and lets focus leave across it', () => {
		expect(kept({ kind: 'choice', orientation: 'horizontal' })).toEqual(['left', 'right']);
		expect(kept({ kind: 'choice', orientation: 'vertical' })).toEqual(['up', 'down']);
	});

	it('keeps every arrow in a menu or list', () => {
		expect(kept({ kind: 'list' })).toEqual(DIRECTIONS);
	});

	it('keeps no arrow on a select field or any other element', () => {
		expect(kept({ kind: 'select' })).toEqual([]);
		expect(kept({ kind: 'other' })).toEqual([]);
	});

	it('keeps no arrow on a control that adjusts on select before it is adjusted', () => {
		expect(kept({ kind: 'adjustable' })).toEqual([]);
	});
});

describe('keepsEscape', () => {
	it('keeps Escape only in a search field with text', () => {
		expect(
			keepsEscape({
				kind: 'text',
				caretAtStart: false,
				caretAtEnd: true,
				multiline: false,
				clearsOnEscape: true
			})
		).toBe(true);
		expect(keepsEscape(text(true, true))).toBe(false);
		expect(keepsEscape({ kind: 'list' })).toBe(false);
		expect(keepsEscape({ kind: 'other' })).toBe(false);
	});
});
