/**
 * Generates the artwork: the icon, "tv" in white, set in the wordmark's typeface (horizon-design's
 * Horizon Sans, bold, semi-expanded, tight), on a rounded tile of the same galaxy that fills
 * ".tv" in the wordmark (`src/lib/shell/Wordmark.svelte`), drawn from the dark theme's colour
 * tokens. Chromium (through Playwright) renders it, so the letters are the font's own. The app,
 * inside its shells, has no browser tab: the icon is the website's favicon,
 * `website/static/favicon.png`. The Android app's icon, banner and colours are rendered by
 * `android-artwork.ts`, its picture-in-picture window's buttons written by `android-icons.ts`, the
 * desktop app's icons by `desktop-icons.ts`.
 *
 * Run through `just artwork`; the output is committed, since it changes only with the design.
 * @module
 */

import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { tokenValues } from 'horizon-design/tokens';
import { chromium } from 'playwright';
import { renderAndroidArtwork } from './android-artwork.ts';
import { writeAndroidIcons } from './android-icons.ts';
import { renderDesktopIcons } from './desktop-icons.ts';

const { primary, accent, info, paper } = tokenValues.dark;

/** The icon's side, in pixels. Browsers scale it down for tabs (16 and 32 px). */
const SIZE = 64;

const font = readFileSync(
	fileURLToPath(import.meta.resolve('horizon-design/horizon-design.css')).replace(
		/horizon-design\.css$/,
		'fonts/HorizonSans-latin.woff2'
	)
).toString('base64');

/** The page Chromium renders: the tile, its galaxy, and the letters. */
const page = `<!doctype html>
<style>
	@font-face {
		font-family: 'Horizon Sans';
		src: url('data:font/woff2;base64,${font}') format('woff2-variations');
		font-weight: 100 900;
		font-stretch: 75% 125%;
	}
	html, body { margin: 0; background: transparent; }
	.tile {
		width: ${String(SIZE)}px;
		height: ${String(SIZE)}px;
		border-radius: ${String(SIZE * 0.22)}px;
		display: grid;
		place-items: center;
		background:
			radial-gradient(ellipse 70% 90% at 20% 75%, ${info.hex}, transparent 70%),
			radial-gradient(ellipse 60% 80% at 85% 30%, ${accent.hex}, transparent 75%),
			linear-gradient(115deg, ${primary.hex}, ${accent.hex});
		color: ${paper.hex};
		font-family: 'Horizon Sans';
		font-weight: 700;
		font-stretch: semi-expanded;
		letter-spacing: -0.025em;
		font-size: ${String(SIZE * 0.6)}px;
		line-height: 1;
	}
	/* Optical centring: the letters sit on their baseline, a little high in the box. */
	.tile span { transform: translateY(-4%); }
</style>
<div class="tile"><span>tv</span></div>`;

const browser = await chromium.launch();
try {
	const tab = await browser.newPage({ viewport: { width: SIZE, height: SIZE } });
	await tab.setContent(page);
	await tab.evaluate(() => document.fonts.ready);
	await tab.locator('.tile').screenshot({
		path: fileURLToPath(new URL('../../website/static/favicon.png', import.meta.url)),
		omitBackground: true
	});
	await renderAndroidArtwork(browser);
	writeAndroidIcons();
	await renderDesktopIcons(browser, page, SIZE);
} finally {
	await browser.close();
}
