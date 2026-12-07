/**
 * Renders the desktop app's icons from the icon page `generate-artwork.ts` draws (the "tv" tile),
 * at a high device scale factor so the letters and the galaxy are drawn at full resolution, never
 * upscaled:
 *
 * - `desktop/build-resources/icon.png`, 1024 × 1024: the tile edge to edge, for Windows and Linux
 *   (electron-builder derives the `.ico` and the Linux sizes from it).
 * - `desktop/build-resources/icon-mac.png`, 1024 × 1024: the tile inside macOS's icon grid (a
 *   transparent margin around a body of about 820 px), as macOS icons are drawn.
 * @module
 */

import { fileURLToPath } from 'node:url';
import type { Browser } from 'playwright';

/** The side of the rendered icons, in pixels. */
const ICON_SIZE = 1024;

/** The share of a macOS icon's canvas its body covers (Apple's grid: 824 of 1024). */
const MAC_BODY_SHARE = 0.8;

/** Where the icons are written. */
const OUTPUT = new URL('../../desktop/build-resources/', import.meta.url);

/**
 * Renders `page` (whose tile is `tileSize` CSS pixels wide, at its top left) into `file`, the
 * tile centred on a transparent canvas of which it covers `share`.
 */
async function renderIcon(
	browser: Browser,
	page: string,
	tileSize: number,
	share: number,
	file: string
): Promise<void> {
	const canvas = Math.round(tileSize / share);
	const margin = (canvas - tileSize) / 2;
	const tab = await browser.newPage({
		viewport: { width: canvas, height: canvas },
		deviceScaleFactor: ICON_SIZE / canvas
	});
	try {
		await tab.setContent(page);
		await tab.addStyleTag({ content: `body { padding: ${String(margin)}px; }` });
		await tab.evaluate(() => document.fonts.ready);
		await tab.screenshot({
			path: fileURLToPath(new URL(file, OUTPUT)),
			clip: { x: 0, y: 0, width: canvas, height: canvas },
			omitBackground: true
		});
	} finally {
		await tab.close();
	}
}

/** Renders the desktop icons from the icon `page`, whose tile is `tileSize` CSS pixels wide. */
export async function renderDesktopIcons(
	browser: Browser,
	page: string,
	tileSize: number
): Promise<void> {
	await renderIcon(browser, page, tileSize, 1, 'icon.png');
	await renderIcon(browser, page, tileSize, MAC_BODY_SHARE, 'icon-mac.png');
}
