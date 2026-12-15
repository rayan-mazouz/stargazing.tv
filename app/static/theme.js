/**
 * Sets the theme before the first paint, so the page never flashes the other theme or the default
 * colours: reads the mode horizon-design's theme controller saves (`horizon-theme` in
 * `localStorage`) and applies the theme it resolves to as `data-theme` on `<html>`, following the
 * OS when no mode is saved; and applies the colour theme the app keeps a copy of
 * (`stargazing-colour-theme`, see `lib/colour-themes/`) as `data-colour-theme`. A name no
 * stylesheet knows only leaves the default colours. It is a file rather than an inline script so
 * the content security policy needs no exception for it; the app takes over once it starts.
 */
{
	let mode = null;
	let colourTheme = null;
	try {
		mode = localStorage.getItem('horizon-theme');
		colourTheme = localStorage.getItem('stargazing-colour-theme');
	} catch {
		// Storage disabled: follow the OS, as the theme controller does, in the default colours.
	}
	const dark =
		mode === 'dark' ||
		(mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
	document.documentElement.dataset.theme = dark ? 'dark' : 'light';
	if (colourTheme !== null && /^[a-z]+$/.test(colourTheme)) {
		document.documentElement.dataset.colourTheme = colourTheme;
	}
}
