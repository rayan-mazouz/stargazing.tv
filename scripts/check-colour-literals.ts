/**
 * Checks that no colour is hardcoded (AGENTS.md, Styling and design): no hex colour, no colour
 * function (`rgb()`, `hsl()`, `oklch()`, …), no named colour as a CSS value, and no class of
 * Tailwind's default palette, in TypeScript, JavaScript, Svelte, CSS and HTML. Colours come from
 * horizon-design's tokens, or the colour themes' palettes over them, even in the artwork (`website/scripts/generate-artwork.ts` renders it from
 * them); images aren't scanned. Exits with an error and every offending line when one is found.
 * @module
 */

import { readFileSync } from 'node:fs';
import { sourceFiles } from './source-files.ts';

const PALETTE =
	'slate|gray|zinc|neutral|stone|red|orange|amber|yellow|lime|green|emerald|teal|cyan|sky|blue|indigo|violet|purple|fuchsia|pink|rose';
const UTILITIES =
	'bg|text|border|border-[trblxy]|ring|ring-offset|outline|fill|stroke|from|via|to|decoration|shadow|accent|caret|divide|placeholder|inset-shadow';

/**
 * The one colour allowed outside the tokens, by the owner's decision (AGENTS.md, Styling and
 * design): black behind the video, defined once in the app's stylesheet.
 */
const ALLOWED = {
	file: 'app/src/lib/shell/app.css',
	line: '--color-video-backdrop: oklch(0 0 0);'
};

/**
 * The colour themes' palettes, the one place colours are written (AGENTS.md, Styling and design):
 * in their stylesheet, and only as a custom property's `oklch()` value.
 */
const PALETTES = {
	file: 'app/src/lib/colour-themes/colour-themes.css',
	line: /^--[a-z0-9-]+: oklch\([\d. /]+\);$/
};

/** Whether `line` of `file` is a colour the rules above allow. */
function isAllowed(file: string, line: string): boolean {
	const trimmed = line.trim();
	return (
		(file === ALLOWED.file && trimmed === ALLOWED.line) ||
		(file === PALETTES.file && PALETTES.line.test(trimmed))
	);
}

/** A rule: what it finds, and what to tell whoever wrote it. */
interface Rule {
	readonly pattern: RegExp;
	readonly message: string;
}

const RULES: readonly Rule[] = [
	{
		pattern: /(?<![\w&/-])#(?:[0-9a-f]{3,4}|[0-9a-f]{6}|[0-9a-f]{8})\b(?![\w-])/i,
		message: 'hex colour'
	},
	{
		pattern: /\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color)\(/,
		message: 'colour function'
	},
	{
		pattern: new RegExp(`\\b(?:${UTILITIES})-(?:(?:${PALETTE})-\\d{2,3}|black|white)\\b`),
		message: "Tailwind's default palette"
	},
	{
		pattern:
			/\b(?:color|background(?:-color)?|border(?:-[a-z]+)?-color|fill|stroke|outline-color)\s*:\s*(?:black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|navy|teal|maroon|olive|lime|aqua|fuchsia)\b/,
		message: 'named colour'
	}
];

/** Lines, of every source file but this one, that break a rule. */
const findings = sourceFiles(['.ts', '.js', '.svelte', '.css', '.html'])
	.filter((file) => file !== 'scripts/check-colour-literals.ts')
	.flatMap((file) =>
		readFileSync(file, 'utf8')
			.split('\n')
			.flatMap((line, index) =>
				(isAllowed(file, line) ? [] : RULES)
					.filter((rule) => rule.pattern.test(line))
					.map((rule) => `${file}:${String(index + 1)}: ${rule.message}: ${line.trim()}`)
			)
	);

for (const finding of findings) process.stdout.write(`${finding}\n`);
if (findings.length > 0) process.exitCode = 1;
