/**
 * Loads the interface's font before the first page renders. The font is declared with
 * `font-display: swap`: drawn first in a fallback font, the first page's text reflowed when the
 * font arrived, moving what followed it (a layout shift of 0.2 on a title page under Lighthouse's
 * mobile profile). The root layout's `load` awaits this alongside the library, which it outlasts
 * only on a device that reads its own files slower than its storage. The font stack comes from
 * horizon-design's `--font-sans`; text in scripts other than Latin loads its own file when shown.
 * @module
 */

/** Resolves once the interface's font is loaded or has failed to load; never rejects. */
export async function loadInterfaceFont(): Promise<void> {
	const stack = getComputedStyle(document.documentElement).getPropertyValue('--font-sans').trim();
	if (stack === '') return;
	try {
		await document.fonts.load(`1em ${stack}`);
	} catch {
		// An unparsable stack: the page renders with whatever font the browser has.
	}
}
