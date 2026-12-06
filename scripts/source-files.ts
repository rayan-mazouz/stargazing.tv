/**
 * Lists the repository's source files for the convention checks: every file git tracks or would
 * track (ignored files left out), filtered by extension.
 * @module
 */

import { execFileSync } from 'node:child_process';

/** The repository's files whose names end with one of `extensions`, relative to its root. */
export function sourceFiles(extensions: readonly string[]): string[] {
	const output = execFileSync('git', ['ls-files', '--cached', '--others', '--exclude-standard'], {
		encoding: 'utf8'
	});
	return output
		.split('\n')
		.filter((file) => extensions.some((extension) => file.endsWith(extension)));
}
