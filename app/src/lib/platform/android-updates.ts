/**
 * The Android shell's updater, as the app sees it: our plugin reads the Android feed natively
 * (the page never calls the download origin), downloads and verifies the APK, and hands it to
 * Android's installer, which asks the user to confirm unless Android lets the app update itself
 * (the plugin shows that confirmation once the app is in front, and says when it waits for that).
 * Every answer the plugin gives is validated here before the app sees it.
 * @module
 */

import * as v from 'valibot';
import { UPDATE_ERRORS } from '@stargazing/bridge/updates';
import { versionSchema } from '@stargazing/releases/version';
import type { UpdateShell } from '#lib/updates/update-shell.ts';
import type { AndroidShellPlugin } from './android-plugin.ts';

const failedSchema = v.object({ kind: v.literal('failed'), error: v.picklist(UPDATE_ERRORS) });

const checkSchema = v.variant('kind', [
	v.object({ kind: v.literal('upToDate') }),
	v.object({ kind: v.literal('available'), release: versionSchema }),
	failedSchema
]);

const downloadSchema = v.variant('kind', [
	v.object({ kind: v.literal('downloaded') }),
	failedSchema
]);

const installSchema = v.variant('kind', [
	v.object({ kind: v.literal('installing') }),
	failedSchema
]);

const progressSchema = v.object({ fraction: v.pipe(v.number(), v.minValue(0), v.maxValue(1)) });

/** What the app makes of an answer the plugin shouldn't have given, or a call that failed. */
const INVALID_ANSWER = { kind: 'failed', error: 'unavailable' } as const;

/** What `call` resolves with, validated by `schema`; never rejects. */
async function answer<Output>(
	call: () => Promise<unknown>,
	schema: v.GenericSchema<unknown, Output>
): Promise<Output | typeof INVALID_ANSWER> {
	try {
		const result = v.safeParse(schema, await call());
		return result.success ? result.output : INVALID_ANSWER;
	} catch {
		return INVALID_ANSWER;
	}
}

/**
 * Listens to the plugin's `event`; returns the function that stops. The listener's handle arrives
 * later, so a stop before it arrives removes it as soon as it does.
 */
function listen(
	plugin: AndroidShellPlugin,
	event: 'updateProgress' | 'updateConfirmationWaiting' | 'updateInstallFailed',
	listener: (data: unknown) => void
): () => void {
	let stopped = false;
	const handle = plugin.addListener(event, listener).catch(() => undefined);
	return () => {
		if (stopped) return;
		stopped = true;
		void handle.then((listening) => listening?.remove());
	};
}

/** The updater of the Android shell, through `plugin`. */
export function androidUpdateShell(plugin: AndroidShellPlugin): UpdateShell {
	return {
		installs: 'whenDownloaded',
		check: () => answer(() => plugin.checkForUpdate(), checkSchema),
		async download(onProgress) {
			const stop = listen(plugin, 'updateProgress', (data) => {
				const progress = v.safeParse(progressSchema, data);
				if (progress.success) onProgress(progress.output.fraction);
			});
			const result = await answer(() => plugin.downloadUpdate(), downloadSchema);
			stop();
			return result;
		},
		install: () => answer(() => plugin.installUpdate(), installSchema),
		listenToInstallation(listeners) {
			const stopFailures = listen(plugin, 'updateInstallFailed', () => {
				listeners.failed();
			});
			const stopConfirmations = listen(plugin, 'updateConfirmationWaiting', () => {
				listeners.waitingForConfirmation();
			});
			return () => {
				stopFailures();
				stopConfirmations();
			};
		}
	};
}
