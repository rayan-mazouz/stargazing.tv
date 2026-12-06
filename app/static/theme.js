/**
 * Sets the theme before the first paint, so the page never flashes the other theme: reads the
 * mode horizon-design's theme controller saves (`horizon-theme` in `localStorage`) and applies
 * the theme it resolves to as `data-theme` on `<html>`, following the OS when no mode is saved.
 * It is a file rather than an inline script so the content security policy needs no exception
 * for it; the theme controller takes over once the app starts.
 */
{
	let mode = null;
	try {
		mode = localStorage.getItem('horizon-theme');
	} catch {
		// Storage disabled: follow the OS, as the theme controller does.
	}
	const dark =
		mode === 'dark' ||
		(mode !== 'light' && window.matchMedia('(prefers-color-scheme: dark)').matches);
	document.documentElement.dataset.theme = dark ? 'dark' : 'light';
}
