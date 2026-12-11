/**
 * The end-to-end suite's axe check, shared by the accessibility suites.
 * @module
 */

import AxeBuilder from '@axe-core/playwright';
import { expect, type Page } from '@playwright/test';

/** Whether every animation of the page that ends (an overlay's fade-in, not a spinner) has ended. */
function animationsEnded(page: Page): Promise<boolean> {
	return page.evaluate(() =>
		document
			.getAnimations()
			.every(
				(animation) =>
					animation.playState !== 'running' ||
					animation.effect?.getComputedTiming().endTime === Infinity
			)
	);
}

/**
 * Checks axe finds no violation on the page, once its animations have ended: axe reads colours
 * as drawn, and while a dialog fades in, what is behind it shows through its text.
 */
export async function expectNoAxeViolations(page: Page): Promise<void> {
	// Sections revealed by scrolling are drawn translucent until scrolled into view, so axe
	// would measure their contrast mid-reveal; reduced motion shows them as they end up.
	await page.emulateMedia({ reducedMotion: 'reduce' });
	try {
		await expect.poll(() => animationsEnded(page)).toBe(true);
		const results = await new AxeBuilder({ page }).analyze();
		expect(
			results.violations.map((violation) => ({
				id: violation.id,
				nodes: violation.nodes.map((node) => node.target.join(' '))
			}))
		).toEqual([]);
	} finally {
		// The page keeps the motion the device asks for: reduced only for the check, since a
		// panel opened or closed afterwards would have no exit animation to finish on.
		await page.emulateMedia({ reducedMotion: null });
	}
}
