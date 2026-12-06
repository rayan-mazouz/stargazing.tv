/**
 * Checks that every source file starts with the header AGENTS.md requires: a doc comment with `@module` in
 * TypeScript, a block comment in JavaScript, CSS and Kotlin, an `@component` comment in
 * Svelte. Generated files are ignored by git, so they are never listed. Exits with an error and
 * the list of offending files when one lacks its header.
 * @module
 */

import { readFileSync } from 'node:fs';
import { sourceFiles } from './source-files.ts';

/** Whether `text` (a file's content) starts with the header its kind of file needs. */
function hasHeader(file: string, text: string): boolean {
	if (file.endsWith('.svelte')) return /^<!--\s*@component\b/.test(text);
	if (file.endsWith('.ts')) return /^\/\*\*[\s\S]*?@module[\s\S]*?\*\//.test(text);
	return text.startsWith('/*');
}

const missing = sourceFiles(['.ts', '.js', '.svelte', '.css', '.kt', '.kts']).filter(
	(file) => !hasHeader(file, readFileSync(file, 'utf8'))
);
for (const file of missing) process.stdout.write(`missing header: ${file}\n`);
if (missing.length > 0) process.exitCode = 1;
