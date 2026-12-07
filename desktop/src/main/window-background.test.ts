/**
 * Tests that the window's background is each theme's page background.
 * @module
 */

import { tokenValues } from 'horizon-design/tokens';
import { describe, expect, it } from 'vitest';
import { windowBackgroundColour } from './window-background.ts';

describe('windowBackgroundColour', () => {
	it("is horizon-design's background token of the system's theme", () => {
		expect(windowBackgroundColour(true)).toBe(tokenValues.dark.background.hex);
		expect(windowBackgroundColour(false)).toBe(tokenValues.light.background.hex);
		expect(windowBackgroundColour(true)).not.toBe(windowBackgroundColour(false));
	});
});
