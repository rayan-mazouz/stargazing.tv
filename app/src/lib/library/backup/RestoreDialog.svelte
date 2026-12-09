<!--
@component
The restore dialog (AGENTS.md, Backups): reading the backup, then what it holds (when it was made,
on which device, how many progress and watchlist entries) and the choice of merge or replace, each
explained; a replace says the current library is backed up first when a folder is set up. Merge
is offered only while the saved library could be read. If the backup first fails, the user may
replace anyway; a restore that fails unexpectedly says so. Every step is announced.
-->
<script lang="ts">
	import { Button, Dialog } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '../library-state.svelte.ts';
	import { mayWrite } from '../storage-status.ts';
	import {
		backupTime,
		countsOf,
		deviceName,
		problemMessage,
		readErrorMessage
	} from './backup-messages.ts';
	import type { DeviceId } from './device-id.ts';
	import type { RestoreFlow, RestoreFlowError } from './restore-flow.svelte.ts';

	let { flow, thisDevice }: { flow: RestoreFlow; thisDevice: DeviceId } = $props();

	const library = getLibrary();

	const step = $derived(flow.step);
	const backup = $derived(
		step.kind === 'ready' || step.kind === 'restoring' || step.kind === 'failed'
			? step.backup
			: undefined
	);
	const canMerge = $derived(mayWrite(library.storage));

	function errorMessage(error: RestoreFlowError): string {
		switch (error.kind) {
			case 'libraryUnread':
				return m.backups_restore_library_unread();
			case 'settingsUnread':
				return m.backups_restore_settings_unread();
			case 'safetyBackupFailed':
				return m.backups_restore_safety_failed({ reason: problemMessage(error.problem) });
			case 'failed':
				return m.backups_restore_failed();
			default: {
				const unknownError: never = error;
				return unknownError;
			}
		}
	}
</script>

<Dialog
	title={m.backups_restore_title()}
	closeLabel={m.action_close()}
	open={step.kind !== 'closed'}
	onOpenChange={(details) => {
		if (!details.open) flow.close();
	}}
>
	<div class="flex flex-col gap-4">
		{#if backup !== undefined}
			<p class="text-md">
				{m.backups_restore_made({
					time: backupTime(backup.madeAt),
					device: deviceName(backup.deviceId, thisDevice)
				})}
				{countsOf({
					progressCount: backup.library.progress.length,
					watchlistCount: backup.library.watchlist.length
				})}
			</p>
		{/if}
		<div role="status" class="text-md empty:hidden">
			{#if step.kind === 'reading'}
				{m.backups_reading()}
			{:else if step.kind === 'restoring'}
				{m.backups_restoring()}
			{:else if step.kind === 'unreadable'}
				<span class="text-danger">
					{m.backups_unreadable({ reason: readErrorMessage(step.error) })}
				</span>
			{:else if step.kind === 'failed'}
				<span class="text-danger">{errorMessage(step.error)}</span>
			{/if}
		</div>
		{#if step.kind === 'ready'}
			<div class="flex flex-col gap-1">
				<Button
					variant="tint"
					size="lg"
					class="self-start"
					disabled={!canMerge}
					onclick={() => {
						void flow.restore('merge');
					}}
				>
					{m.backups_restore_merge()}
				</Button>
				<p class="text-sm text-muted">
					{canMerge ? m.backups_restore_merge_hint() : m.backups_restore_library_unread()}
				</p>
			</div>
			<div class="flex flex-col gap-1">
				<Button
					variant="tint"
					size="lg"
					class="self-start"
					onclick={() => {
						void flow.restore('replace');
					}}
				>
					{m.backups_restore_replace()}
				</Button>
				<p class="text-sm text-muted">
					{m.backups_restore_replace_hint()}
					{flow.backsUpFirst ? m.backups_restore_replace_first() : ''}
				</p>
			</div>
		{:else if step.kind === 'failed' && step.error.kind === 'safetyBackupFailed'}
			<Button
				variant="danger"
				size="lg"
				class="self-start"
				onclick={() => {
					void flow.restore('replace', false);
				}}
			>
				{m.backups_restore_replace_anyway()}
			</Button>
		{/if}
	</div>
</Dialog>
