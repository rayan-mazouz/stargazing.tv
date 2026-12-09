/**
 * The project's signing material, committed in `signing/` at the repository's root by the owner's
 * decision (`signing/README.md`): the Android release keystore, the Windows and macOS code signing
 * certificates (PKCS #12), and their passwords in `signing/passwords.json`, whose format this
 * module owns (name, version 0, schema). The release's signing steps read them from the checkout;
 * the passwords are never printed.
 * @module
 */

import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import * as v from 'valibot';

/** The passwords file's format name. */
export const SIGNING_FORMAT = 'stargazing-signing';

/** The one version of the format the release reads. */
export const SIGNING_VERSION = 0;

/** The passwords file, in the signing folder. */
export const SIGNING_FILE_NAME = 'passwords.json';

/** A file of the signing folder: a plain file name, never a path. */
const fileNameSchema = v.pipe(v.string(), v.regex(/^[A-Za-z0-9][A-Za-z0-9._-]{0,99}$/));

const passwordSchema = v.pipe(v.string(), v.minLength(1));

const signingSchema = v.strictObject({
	format: v.literal(SIGNING_FORMAT),
	version: v.literal(SIGNING_VERSION),
	android: v.strictObject({
		keystore: fileNameSchema,
		keyAlias: v.pipe(v.string(), v.minLength(1)),
		keystorePassword: passwordSchema,
		keyPassword: passwordSchema
	}),
	windows: v.strictObject({ certificate: fileNameSchema, password: passwordSchema }),
	macos: v.strictObject({ certificate: fileNameSchema, password: passwordSchema })
});

/** The validated passwords file. */
export type Signing = v.InferOutput<typeof signingSchema>;

/** A platform the release signs for. */
export type SigningPlatform = 'android' | 'windows' | 'macos';

/** The result of {@link parseSigning} and {@link readSigning}. */
export type SigningResult =
	{ readonly ok: true; readonly value: Signing } | { readonly ok: false; readonly error: string };

/** Validates a parsed passwords file; errors name the field, never a value. */
export function parseSigning(value: unknown): SigningResult {
	const result = v.safeParse(signingSchema, value);
	if (result.success) return { ok: true, value: result.output };
	return {
		ok: false,
		error: `${SIGNING_FILE_NAME}: ${v.getDotPath(result.issues[0]) ?? 'file'} is invalid`
	};
}

/** Reads and validates the passwords file of the signing folder at `folder`. */
export function readSigning(folder: string): SigningResult {
	let text: string;
	try {
		text = readFileSync(join(folder, SIGNING_FILE_NAME), 'utf8');
	} catch {
		return { ok: false, error: `${SIGNING_FILE_NAME}: not found in the signing folder` };
	}
	try {
		return parseSigning(JSON.parse(text));
	} catch {
		return { ok: false, error: `${SIGNING_FILE_NAME}: not JSON` };
	}
}

/** The file of the signing folder each platform's signing uses: a keystore or a certificate. */
export function signingFiles(signing: Signing): Readonly<Record<SigningPlatform, string>> {
	return {
		android: signing.android.keystore,
		windows: signing.windows.certificate,
		macos: signing.macos.certificate
	};
}

/**
 * The environment variables the signing step of `platform` reads, for the signing folder at
 * `folder` (an absolute path): the Android build's `STARGAZING_ANDROID_*`
 * (`app/android/app/build.gradle`), or electron-builder's `WIN_CSC_*`. macOS signs from a keychain
 * the release sets up (`scripts/release/macos-keychain.ts`).
 */
export function signingVariables(
	signing: Signing,
	platform: 'android' | 'windows',
	folder: string
): Readonly<Record<string, string>> {
	return platform === 'android'
		? {
				STARGAZING_ANDROID_KEYSTORE: join(folder, signing.android.keystore),
				STARGAZING_ANDROID_KEYSTORE_PASSWORD: signing.android.keystorePassword,
				STARGAZING_ANDROID_KEY_ALIAS: signing.android.keyAlias,
				STARGAZING_ANDROID_KEY_PASSWORD: signing.android.keyPassword
			}
		: {
				WIN_CSC_LINK: join(folder, signing.windows.certificate),
				WIN_CSC_KEY_PASSWORD: signing.windows.password
			};
}

/** The passwords among `platform`'s signing variables: the values a log must never show. */
export function signingPasswords(signing: Signing, platform: SigningPlatform): readonly string[] {
	switch (platform) {
		case 'android':
			return [signing.android.keystorePassword, signing.android.keyPassword];
		case 'windows':
			return [signing.windows.password];
		case 'macos':
			return [signing.macos.password];
		default: {
			const unknown: never = platform;
			return unknown;
		}
	}
}

/**
 * In a GitHub Actions job, tells GitHub to mask each of `values` in the job's logs from now on, so
 * a tool that echoes one shows `***`. Elsewhere, does nothing.
 */
export function maskInGitHubActions(values: readonly string[]): void {
	if (process.env['GITHUB_ACTIONS'] !== 'true') return;
	for (const value of values) process.stdout.write(`::add-mask::${value}\n`);
}
