<!--
@component
The Backups section of the settings (AGENTS.md, Backups and What the interface shows): what a
backup holds and who can read it; the backup folder (pick, change, its status; on Android without a
folder picker, `Documents/stargazing.tv/` and the access it may need, with the explanation of
"All files access" shown once by itself); "Back up now"; automatic backups (on or off, how often,
how many to keep), which need a usable folder to be turned on, never to be turned off; the last
backup and any error; and restore. The status line under "Back up now" is a live region: a backup
made or failing, a restore, a deletion are announced. The section's id, `backups`, is where the failing-backups banner links.
-->
<script lang="ts">
	import { Alert, Button, NativeSelect, SegmentGroup, Switch } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '../library-state.svelte.ts';
	import { getSettings } from '../settings-state.svelte.ts';
	import AllFilesAccessDialog from './AllFilesAccessDialog.svelte';
	import BackupRestore from './BackupRestore.svelte';
	import { backupTime, folderErrorMessage, problemMessage } from './backup-messages.ts';
	import { MAXIMUM_KEPT_BACKUPS, MINIMUM_KEPT_BACKUPS } from './backup-rotation.ts';
	import { BACKUP_FREQUENCIES, type BackupFrequency } from './backup-schedule.ts';
	import { BackupSection, mayTurnAutomatic } from './backup-section.svelte.ts';
	import { getBackups } from './backups.svelte.ts';
	import { RestoreFlow } from './restore-flow.svelte.ts';

	const backups = getBackups();
	const library = getLibrary();
	const settings = getSettings();
	const backupSettings = backups.backupSettings;
	const section = new BackupSection(backups);
	const flow = new RestoreFlow({
		library,
		settings,
		backUpNow: () => backups.backUpNow(),
		canBackUpFirst: () => section.hasFolder,
		restored: () => {
			status = m.backups_restored();
			void section.refresh();
		}
	});

	/** The outcome of the last action of this visit, announced. */
	let status = $state<string | undefined>();
	let explaining = $state(false);

	const FREQUENCY_LABELS: Readonly<Record<BackupFrequency, () => string>> = {
		daily: m.backups_frequency_daily,
		weekly: m.backups_frequency_weekly
	};
	const KEPT_COUNTS = Array.from(
		{ length: MAXIMUM_KEPT_BACKUPS - MINIMUM_KEPT_BACKUPS + 1 },
		(_, index) => MINIMUM_KEPT_BACKUPS + index
	);

	const current = $derived(backupSettings.current);
	const canSwitchAutomatic = $derived(
		mayTurnAutomatic(!current.automatic, section.writable && backupSettings.usable)
	);
	const description = $derived(
		section.folder.kind === 'described' ? section.folder.description : undefined
	);
	const lastOutcome = $derived.by(() => {
		if (current.lastFailure !== undefined) {
			return m.backups_last_failure({
				time: backupTime(current.lastFailure.at),
				reason: problemMessage(current.lastFailure.problem)
			});
		}
		return current.lastSuccessAt === undefined
			? m.backups_never()
			: m.backups_last_success({ time: backupTime(current.lastSuccessAt) });
	});

	/** On a device without a folder picker, explains "All files access" the first time backups are used. */
	function explainOnce(): void {
		if (description?.kind !== 'documents' || description.earlierInstalls !== 'askable') return;
		if (current.allFilesAccessAsked) return;
		backupSettings.update({ allFilesAccessAsked: true });
		explaining = true;
	}

	async function backUpNow(): Promise<void> {
		status = undefined;
		const outcome = await backups.backUpNow();
		status = outcome.ok
			? m.backups_made({ time: backupTime(outcome.value.madeAt) })
			: problemMessage(outcome.error);
		await section.refresh();
		explainOnce();
	}

	function folderProblem(): string | undefined {
		if (section.folder.kind === 'failed') return m.backups_folder_failed();
		if (description?.kind !== 'picked' || description.problem === undefined) return undefined;
		return description.problem === 'folderMissing'
			? m.backups_folder_missing()
			: m.backups_folder_permission();
	}
</script>

<section id="backups" class="flex scroll-mt-20 flex-col gap-4" aria-labelledby="backups-heading">
	<h2 id="backups-heading" class="text-xl font-semibold">{m.settings_backups()}</h2>
	<div class="flex flex-col gap-6 rounded-xl border border-border bg-surface p-4">
		<p class="text-sm text-muted">{m.backups_hint()}</p>

		{#if backupSettings.storage.kind === 'unread' || backupSettings.storage.kind === 'unreadable'}
			<Alert
				variant="warning"
				description={backupSettings.storage.kind === 'unread'
					? m.backups_settings_unread()
					: m.backups_settings_unreadable()}
			>
				<div class="mt-2 flex flex-wrap gap-2">
					{#if backupSettings.storage.kind === 'unread'}
						<Button
							variant="tint"
							size="md"
							onclick={() => {
								void backupSettings.readAgain();
							}}
						>
							{m.action_retry()}
						</Button>
					{/if}
					<Button
						variant="tint"
						size="md"
						onclick={() => {
							backupSettings.reset();
						}}
					>
						{m.backups_settings_reset()}
					</Button>
				</div>
			</Alert>
		{/if}

		<div class="flex flex-col gap-2">
			<span class="text-md font-medium">{m.backups_folder()}</span>
			{#if section.folder.kind === 'unsupported'}
				<p class="text-sm text-muted">{m.backups_folder_unsupported()}</p>
			{:else if description?.kind === 'documents'}
				<p class="text-md break-words">{m.backups_folder_documents()}</p>
				{#if description.writeAccess === 'needsPermission'}
					<p class="text-sm text-fg-2">{m.backups_storage_permission()}</p>
					<Button
						variant="tint"
						size="lg"
						class="self-start"
						onclick={() => {
							void section.requestAccess();
						}}
					>
						{m.backups_storage_permission_allow()}
					</Button>
				{:else if description.earlierInstalls === 'askable'}
					<p class="text-sm text-fg-2">{m.backups_earlier_installs_askable()}</p>
					<Button
						variant="tint"
						size="lg"
						class="self-start"
						onclick={() => {
							explaining = true;
						}}
					>
						{m.backups_all_files_access_allow()}
					</Button>
				{:else if description.earlierInstalls === 'hidden'}
					<p class="text-sm text-fg-2">{m.backups_earlier_installs_hidden()}</p>
				{/if}
			{:else if section.folder.kind !== 'loading'}
				<p class="text-md break-words">
					{description?.kind === 'picked' ? description.name : m.backups_folder_none()}
				</p>
				{#if folderProblem() !== undefined}
					<p class="text-sm text-danger">{folderProblem()}</p>
				{/if}
				<Button
					variant="tint"
					size="lg"
					class="self-start"
					onclick={() => {
						void section.pick();
					}}
				>
					{description?.kind === 'picked' ? m.backups_folder_change() : m.backups_folder_choose()}
				</Button>
			{/if}
		</div>

		{#if section.folder.kind !== 'unsupported'}
			<div class="flex flex-col gap-2">
				<Button
					variant="tint"
					size="lg"
					class="self-start"
					disabled={backups.running || !section.writable || !backupSettings.usable}
					onclick={() => {
						void backUpNow();
					}}
				>
					{backups.running ? m.backups_backing_up() : m.backups_back_up_now()}
				</Button>
				<div role="status" class="flex flex-col gap-1 text-sm">
					<p class="text-fg-2">{status ?? lastOutcome}</p>
					{#if current.rotationFailed}
						<p class="text-fg-2">{m.backups_rotation_failed()}</p>
					{/if}
					{#if section.listing.kind === 'failed' && status === undefined}
						<p class="text-danger">{folderErrorMessage(section.listing.error)}</p>
					{/if}
				</div>
			</div>

			<div class="flex flex-col gap-4">
				<Switch
					size="lg"
					class="flex-row-reverse justify-between gap-6"
					disabled={!canSwitchAutomatic}
					bind:checked={
						() => current.automatic,
						(automatic) => {
							if (!mayTurnAutomatic(automatic, section.writable && backupSettings.usable)) return;
							backups.setAutomatic(automatic);
							if (automatic) explainOnce();
						}
					}
				>
					<span class="flex flex-col gap-1">
						<span class="text-md font-medium">{m.backups_automatic()}</span>
						<span class="text-sm text-muted">{m.backups_automatic_hint()}</span>
					</span>
				</Switch>
				{#if current.automatic}
					<div class="flex flex-wrap items-center justify-between gap-4">
						<span class="text-md font-medium">{m.backups_frequency()}</span>
						<SegmentGroup
							aria-label={m.backups_frequency()}
							size="lg"
							value={current.frequency}
							items={BACKUP_FREQUENCIES.map((frequency) => ({
								value: frequency,
								label: FREQUENCY_LABELS[frequency]()
							}))}
							onValueChange={(details) => {
								const frequency = BACKUP_FREQUENCIES.find((each) => each === details.value);
								if (frequency !== undefined) backupSettings.update({ frequency });
							}}
						/>
					</div>
					<label class="flex flex-col gap-1">
						<span class="text-md font-medium">{m.backups_keep()}</span>
						<span class="text-sm text-muted">{m.backups_keep_hint()}</span>
						<NativeSelect
							size="lg"
							class="mt-1 sm:max-w-xs"
							value={String(current.keep)}
							onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
								const keep = KEPT_COUNTS.find(
									(count) => String(count) === event.currentTarget.value
								);
								if (keep !== undefined) backupSettings.update({ keep });
							}}
						>
							{#each KEPT_COUNTS as count (count)}
								<option value={String(count)}>{count}</option>
							{/each}
						</NativeSelect>
					</label>
				{/if}
			</div>

			<div class="flex flex-col gap-3">
				<h3 class="text-lg font-semibold">{m.backups_restore()}</h3>
				<p class="text-sm text-muted">{m.backups_restore_hint()}</p>
				<BackupRestore
					{section}
					{flow}
					thisDevice={current.deviceId}
					onStatus={(message: string) => {
						status = message;
					}}
				/>
			</div>
		{/if}
	</div>
</section>

<AllFilesAccessDialog
	bind:open={explaining}
	onContinue={() => {
		void section.requestAccess();
	}}
/>

<svelte:document
	onvisibilitychange={() => {
		// The folder may have changed while the app was away (a system screen, another app).
		if (document.visibilityState === 'visible') void section.refresh();
	}}
/>

<div
	class="hidden"
	{@attach () => () => {
		section.close();
	}}
></div>
