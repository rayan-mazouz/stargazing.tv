/**
 * horizon-design's density on `<html>` (AGENTS.md, Input, focus and navigation: targets of at
 * least 48 × 48 CSS pixels): `touch` everywhere, whose controls and hit areas are 48 px or more,
 * and `tv` under the TV layout (a screen with no pointing device, see `app.css`), whose controls
 * are as high as their larger text needs and whose focus rings are thicker. `app.html` starts with
 * `touch`, so the first paint already has its targets.
 * @module
 */

/** The TV layout's media query, the same as `app.css`'s. */
export const TV_LAYOUT = '(any-pointer: none)';

/** Keeps `data-density` in step with the TV layout, until the returned function is called. */
export function attachDensity(): () => void {
	const tvLayout = matchMedia(TV_LAYOUT);
	const apply = (): void => {
		document.documentElement.dataset['density'] = tvLayout.matches ? 'tv' : 'touch';
	};
	apply();
	tvLayout.addEventListener('change', apply);
	return () => {
		tvLayout.removeEventListener('change', apply);
	};
}
