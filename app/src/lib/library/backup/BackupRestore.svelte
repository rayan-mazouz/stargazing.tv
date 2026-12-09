<!--
@component
Restore, in the Backups section (AGENTS.md, Backups): the backups found in the folder, every
device's, newest first and a page at a time, each with its date, its device and its counts once
read; restoring one, or a file picked on the device; and deleting one, after a confirmation.
Results are announced in the section's status (`onStatus`).
-->
<script lang="ts">
	import { AlertDialog, Button } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { BackupSection } from './backup-section.svelte.ts';
	import type { ListedBackup } from './backup-restore.ts';
	import {
		backupTime,
		countsOf,
		deviceName,
		folderErrorMessage,
		readErrorMessage
	} from './backup-messages.ts';
	import type { DeviceId } from './device-id.ts';
	import type { RestoreFlow } from './restore-flow.svelte.ts';
	import RestoreDialog from './RestoreDialog.svelte';

	let {
		section,
		flow,
		thisDevice,
		onStatus
	}: {
		section: BackupSection;
		flow: RestoreFlow;
		thisDevice: DeviceId;
		onStatus: (message: string) => void;
	} = $props();

	const id = $props.id();

	let fileInput: HTMLInputElement | undefined = $state();
	/** The backup whose deletion is asked for, kept while its dialog closes. */
	let deleting: ListedBackup | undefined = $state();
	let confirmingDeletion = $state(false);

	const listing = $derived(section.listing);

	async function deleteBackup(backup: ListedBackup): Promise<void> {
		const deleted = await section.delete(backup.name);
		onStatus(
			deleted.ok
				? m.backups_deleted()
				: m.backups_delete_failed({ reason: folderErrorMessage(deleted.error) })
		);
	}
</script>

<div class="flex flex-col gap-3">
	{#if listing.kind === 'loading'}
		<p class="text-md text-muted">{m.backups_list_loading()}</p>
	{:else if listing.kind === 'failed'}
		<p class="text-md text-danger">
			{m.backups_list_failed({ reason: folderErrorMessage(listing.error) })}
		</p>
	{:else if listing.kind === 'listed'}
		{#if listing.backups.length === 0}
			<p class="text-md text-muted">{m.backups_list_empty()}</p>
		{:else}
			<ul class="flex flex-col divide-y divide-border">
				{#each listing.backups.slice(0, section.shown) as backup (backup.name)}
					{@const summary = section.summaries.get(backup.name)}
					{@const timeId = `${id}-${backup.name}`}
					<li class="flex flex-wrap items-center gap-x-4 gap-y-2 py-3">
						<span class="flex min-w-0 flex-1 flex-col gap-1">
							<span class="text-md font-medium" id={timeId}>{backupTime(backup.madeAt)}</span>
							<span class="text-sm text-muted">
								{deviceName(backup.deviceId, thisDevice)}
								{#if summary?.kind === 'read'}
									· {countsOf(summary.summary)}
								{:else if summary?.kind === 'loading'}
									· {m.backups_summary_loading()}
								{/if}
							</span>
							{#if summary?.kind === 'unreadable'}
								<span class="text-sm text-danger">
									{m.backups_unreadable({ reason: readErrorMessage(summary.error) })}
								</span>
							{/if}
						</span>
						<span class="flex flex-wrap gap-2">
							<Button
								variant="tint"
								size="lg"
								aria-describedby={timeId}
								disabled={summary?.kind === 'unreadable'}
								onclick={() => {
									void flow.open(() => section.readBackup(backup.name));
								}}
							>
								{m.backups_restore_action()}
							</Button>
							<Button
								variant="ghost"
								size="lg"
								aria-describedby={timeId}
								onclick={() => {
									deleting = backup;
									confirmingDeletion = true;
								}}
							>
								{m.backups_delete_action()}
							</Button>
						</span>
					</li>
				{/each}
			</ul>
			{#if listing.backups.length > section.shown}
				<Button
					variant="ghost"
					size="lg"
					class="self-start"
					onclick={() => {
						section.showMore();
					}}
				>
					{m.backups_show_more()}
				</Button>
			{/if}
		{/if}
	{/if}

	<input
		bind:this={fileInput}
		type="file"
		accept=".json,application/json"
		class="hidden"
		onchange={(event) => {
			const file = event.currentTarget.files?.[0];
			event.currentTarget.value = '';
			if (file !== undefined) void flow.open(() => section.readFile(file));
		}}
	/>
	<Button
		variant="tint"
		size="lg"
		class="self-start"
		onclick={() => {
			fileInput?.click();
		}}
	>
		{m.backups_open_file()}
	</Button>
</div>

<RestoreDialog {flow} {thisDevice} />

<AlertDialog
	title={m.backups_delete_title()}
	description={deleting === undefined
		? ''
		: m.backups_delete_description({
				time: backupTime(deleting.madeAt),
				device: deviceName(deleting.deviceId, thisDevice)
			})}
	cancelLabel={m.action_cancel()}
	actionLabel={m.backups_delete_action()}
	bind:open={confirmingDeletion}
	onAction={() => {
		if (deleting !== undefined) void deleteBackup(deleting);
	}}
/>
