<!--
@component
The offer to restore a backup an earlier install left (AGENTS.md, Backups): on a launch with an
empty library, on Android without a folder picker, the newest backup found in
Documents/stargazing.tv. Restore reads it, validates it in full and makes it the library (there is
nothing to merge with); Not now, or closing, declines. Either way the offer isn't made again.
Loaded on demand by the root layout once an offer is made, then kept mounted so it closes as any
dialog does.
-->
<script lang="ts">
	import { Button, Dialog } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { shellBackupFolder } from '#lib/platform/shell-backup-folder.ts';
	import { getLibrary } from '../library-state.svelte.ts';
	import { getSettings } from '../settings-state.svelte.ts';
	import { backupTime, readErrorMessage } from './backup-messages.ts';
	import { readFolderBackup, restoreBackup, type ListedBackup } from './backup-restore.ts';
	import { getBackups } from './backups.svelte.ts';

	const backups = getBackups();
	/**
	 * The backup offered, kept while the dialog closes: the dialog mounts with the session's one
	 * offer (an answered offer isn't made again).
	 */
	const shown = backups.offer;
	const library = getLibrary();
	const settings = getSettings();

	let restoring = $state(false);
	let failure = $state<string | undefined>();

	async function restore(offer: ListedBackup): Promise<void> {
		restoring = true;
		failure = undefined;
		const folder = await shellBackupFolder();
		const read =
			folder === undefined
				? ({ ok: false, error: { kind: 'noFolder' } } as const)
				: await readFolderBackup(folder, offer.name);
		if (!read.ok) {
			restoring = false;
			failure = m.backups_offer_failed({ reason: readErrorMessage(read.error) });
			return;
		}
		const restored = await restoreBackup(
			{ backup: read.value, mode: 'replace', backUpFirst: false },
			{ library, settings, backUpNow: () => backups.backUpNow() }
		);
		restoring = false;
		if (!restored.ok) {
			failure = m.backups_offer_failed({ reason: m.backups_restore_settings_unread() });
			return;
		}
		backups.answerOffer();
	}
</script>

<Dialog
	title={m.backups_offer_title()}
	description={shown === undefined
		? ''
		: m.backups_offer_description({ time: backupTime(shown.madeAt) })}
	closeLabel={m.action_close()}
	open={backups.offer !== undefined}
	onOpenChange={(details) => {
		if (!details.open && !restoring) backups.answerOffer();
	}}
>
	<p role="status" class="text-md text-danger empty:hidden">{failure}</p>
	{#snippet footer()}
		<Button
			variant="tint"
			size="lg"
			disabled={restoring}
			onclick={() => {
				backups.answerOffer();
			}}
		>
			{m.action_not_now()}
		</Button>
		<Button
			variant="primary"
			size="lg"
			autofocus
			disabled={restoring}
			onclick={() => {
				if (backups.offer !== undefined) void restore(backups.offer);
			}}
		>
			{restoring ? m.backups_restoring() : m.backups_offer_restore()}
		</Button>
	{/snippet}
</Dialog>
