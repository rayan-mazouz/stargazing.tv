/**
 * Sets up the macOS release job's signing keychain: a keychain of the job's own holding the
 * self-signed certificate from `signing/` (`@stargazing/releases/signing`), trusted for code
 * signing (codesign, and electron-builder's search for an identity, accept only a trusted one),
 * then names it to the job's next steps as `CSC_KEYCHAIN`, which `desktop/scripts/package.ts
 * --signed` needs. macOS only; run by `just release-keychain`. No password is printed: the
 * certificate's is masked in the job's logs, the keychain's is random and never shown.
 * @module
 */

import { spawnSync } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { appendFileSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { maskInGitHubActions, readSigning, signingPasswords } from '@stargazing/releases/signing';

/** The certificate's common name (`desktop/electron-builder.config.ts`). */
const COMMON_NAME = 'stargazing.tv';

const signingFolder = fileURLToPath(new URL('../../signing', import.meta.url));
const signing = readSigning(signingFolder);
if (!signing.ok) throw new Error(`The signing keychain needs signing/: ${signing.error}`);
maskInGitHubActions(signingPasswords(signing.value, 'macos'));
const certificate = join(signingFolder, signing.value.macos.certificate);
const { password } = signing.value.macos;

/** Runs `command`, failing without echoing its arguments, which may hold a password. */
function run(command: string, args: readonly string[]): string {
	const result = spawnSync(command, args, {
		encoding: 'utf8',
		stdio: ['ignore', 'pipe', 'inherit']
	});
	if (result.status !== 0) throw new Error(`${command} ${args[0] ?? ''} failed`);
	return result.stdout;
}

const folder = mkdtempSync(join(process.env['RUNNER_TEMP'] ?? tmpdir(), 'stargazing-keychain-'));
const keychain = join(folder, 'signing.keychain-db');
const keychainPassword = randomBytes(24).toString('hex');
maskInGitHubActions([keychainPassword]);
run('security', ['create-keychain', '-p', keychainPassword, keychain]);
run('security', ['set-keychain-settings', '-lut', '21600', keychain]);
run('security', ['unlock-keychain', '-p', keychainPassword, keychain]);
run('security', ['import', certificate, '-k', keychain, '-P', password, '-T', '/usr/bin/codesign']);
run('security', [
	'set-key-partition-list',
	'-S',
	'apple-tool:,apple:,codesign:',
	'-s',
	'-k',
	keychainPassword,
	keychain
]);
const searched = run('security', ['list-keychains', '-d', 'user'])
	.split('\n')
	.map((line) => line.trim().replaceAll('"', ''))
	.filter((line) => line !== '');
run('security', ['list-keychains', '-d', 'user', '-s', keychain, ...searched]);
const pem = join(folder, 'certificate.pem');
writeFileSync(pem, run('security', ['find-certificate', '-c', COMMON_NAME, '-p', keychain]));
run('sudo', [
	'security',
	'add-trusted-cert',
	'-d',
	'-r',
	'trustRoot',
	'-p',
	'codeSign',
	'-k',
	'/Library/Keychains/System.keychain',
	pem
]);
rmSync(pem);
const environment = process.env['GITHUB_ENV'];
if (environment === undefined || environment === '') {
	process.stdout.write(`The keychain is ready: export CSC_KEYCHAIN=${keychain}\n`);
} else {
	appendFileSync(environment, `CSC_KEYCHAIN=${keychain}\n`);
	process.stdout.write('The keychain is ready, as CSC_KEYCHAIN\n');
}
