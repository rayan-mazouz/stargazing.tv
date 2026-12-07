/*
 * Follows the system's theme: sets horizon-design's `data-theme` on `<html>` before the first
 * paint, so the page never flashes the other theme, and again whenever the system's theme
 * changes. The website has no theme setting of its own. It is a file rather than an inline
 * script so the content security policy needs no exception for it. Without scripts, the page
 * stays in the dark theme `app.html` sets.
 */
{
	const darkScheme = window.matchMedia('(prefers-color-scheme: dark)');
	const applyTheme = () => {
		document.documentElement.dataset.theme = darkScheme.matches ? 'dark' : 'light';
	};
	applyTheme();
	darkScheme.addEventListener('change', applyTheme);
}
