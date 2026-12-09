/**
 * The release's use of the signing material committed in `signing/`
 * (`packages/releases/src/signing.ts`):
 *
 *   node scripts/release/signing.ts check                  check the folder: the passwords file, and every file it names
 *   node scripts/release/signing.ts android <command>...   run <command> (the APK's build) with the release key's variables
 *
 * The passwords reach the command only through its environment, never its arguments, and are
 * masked in a GitHub Actions job's logs before it starts.
 * @module
 */

import { spawnSync } from 'node:child_process';
import { existsSync } from 'node:fs';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import {
	maskInGitHubActions,
	readSigning,
	signingFiles,
	signingPasswords,
	signingVariables,
	type Signing
} from '@stargazing/releases/signing';

/** The signing folder, at the repository's root. */
const FOLDER = fileURLToPath(new URL('../../signing', import.meta.url));

/** The signing folder's passwords file, with every file it names present. */
function signing(): Signing {
	const result = readSigning(FOLDER);
	if (!result.ok) throw new Error(result.error);
	for (const [platform, file] of Object.entries(signingFiles(result.value))) {
		if (!existsSync(join(FOLDER, file)))
			throw new Error(`signing/: ${platform}'s ${file} is missing`);
	}
	return result.value;
}

const [command, ...rest] = process.argv.slice(2);
if (command === 'check' && rest.length === 0) {
	signing();
	process.stdout.write('The signing folder holds every key, certificate and password\n');
} else if (command === 'android') {
	const [program, ...programArguments] = rest;
	if (program === undefined) throw new Error('usage: signing.ts android <command>...');
	const material = signing();
	maskInGitHubActions(signingPasswords(material, command));
	const result = spawnSync(program, programArguments, {
		stdio: 'inherit',
		env: { ...process.env, ...signingVariables(material, command, FOLDER) }
	});
	if (result.error !== undefined) throw new Error(`could not run ${program}`);
	process.exitCode = result.status ?? 1;
} else {
	throw new Error('usage: signing.ts check | signing.ts android <command>...');
}
