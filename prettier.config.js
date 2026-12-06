/**
 * Prettier configuration for the whole repository: tabs, single quotes, 100 columns, Svelte
 * files through `prettier-plugin-svelte` and Tailwind classes sorted by
 * `prettier-plugin-tailwindcss` against the app's stylesheet.
 * @module
 */

/** @type {import('prettier').Config} */
export default {
	useTabs: true,
	singleQuote: true,
	trailingComma: 'none',
	printWidth: 100,
	plugins: ['prettier-plugin-svelte', 'prettier-plugin-tailwindcss'],
	overrides: [{ files: '*.svelte', options: { parser: 'svelte' } }],
	tailwindStylesheet: './app/src/lib/shell/app.css'
};
