/**
 * Checks that every ESLint suppression names its rule and gives its reason, on the next line only
 * (`// eslint-disable-next-line <rule> -- <reason>`), as AGENTS.md requires: never a file-wide or
 * block `eslint-disable`, never `eslint-disable-line`, never a suppression without a reason.
 * TypeScript's own comments are checked by `@typescript-eslint/ban-ts-comment`.
 * @module
 */

import { readFileSync } from 'node:fs';
import { sourceFiles } from './source-files.ts';

const DIRECTIVE = /eslint-disable(?:-next-line|-line)?\b[^\n]*/g;
const WELL_FORMED = /^eslint-disable-next-line [@\w/-]+(?:, [@\w/-]+)* -- \S/;

const findings = sourceFiles(['.ts', '.js', '.svelte'])
	.filter((file) => file !== 'scripts/check-suppressions.ts')
	.flatMap((file) =>
		readFileSync(file, 'utf8')
			.split('\n')
			.flatMap((line, index) =>
				[...line.matchAll(DIRECTIVE)]
					.filter(([directive]) => !WELL_FORMED.test(directive))
					.map(([directive]) => `${file}:${String(index + 1)}: ${directive}`)
			)
	);

for (const finding of findings) process.stdout.write(`malformed suppression: ${finding}\n`);
if (findings.length > 0) process.exitCode = 1;
