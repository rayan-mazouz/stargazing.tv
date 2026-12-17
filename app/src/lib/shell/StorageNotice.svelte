<!--
@component
The notice that the library isn't being saved (AGENTS.md, Library): no storage on this device (with
a Reload action once storage is ready after the app went on without it), or,
for the settings and for the watch progress and watchlist apart, the last write failed or what was
stored couldn't be read, with the actions that read it again (after a storage failure) or, for
the library, start afresh by clearing it (after a confirmation, loaded on demand). Settings that
can't be read are reset without a notice (see `settings-state`). It sits under the header, in a
live region, so it is announced when it appears.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { getStorageRecovery } from '#lib/library/storage-recovery.svelte.ts';
	import type { SettingsStorageStatus, StorageStatus } from '#lib/library/storage-status.ts';

	const settings = getSettings();
	const library = getLibrary();
	const recovery = getStorageRecovery();

	/** What each part's stored data couldn't be read says. */
	interface UnreadMessages {
		readonly unread: () => string;
		readonly unreadable: () => string;
		readonly otherVersion: (versions: { found: string; expected: string }) => string;
	}

	/** Why the settings aren't saving, or `undefined` while they are (no storage is told apart). */
	function describeSettings(status: SettingsStorageStatus): string | undefined {
		switch (status.kind) {
			case 'saving':
			case 'unavailable':
				return undefined;
			case 'failing':
				return status.error.kind === 'full' ? m.storage_full() : m.storage_failing();
			case 'unread':
				return m.storage_unread();
			default: {
				const unknownKind: never = status;
				return unknownKind;
			}
		}
	}

	const LIBRARY_MESSAGES: UnreadMessages = {
		unread: m.library_storage_unread,
		unreadable: m.library_storage_unreadable,
		otherVersion: m.library_storage_other_version
	};

	/** Why `status` isn't saving, or `undefined` while it is (no storage is told once, apart). */
	function describe(status: StorageStatus, messages: UnreadMessages): string | undefined {
		switch (status.kind) {
			case 'saving':
			case 'unavailable':
				return undefined;
			case 'failing':
				return status.error.kind === 'full' ? m.storage_full() : m.storage_failing();
			case 'unread':
				return messages.unread();
			case 'unreadable':
				return status.error.kind === 'unsupportedVersion'
					? messages.otherVersion({
							found: String(status.error.found),
							expected: String(status.error.expected)
						})
					: messages.unreadable();
			default: {
				const unknownKind: never = status;
				return unknownKind;
			}
		}
	}

	// The settings and the library share one database: without it, neither is saved.
	const unavailable = $derived(
		settings.storage.kind === 'unavailable' || library.storage.kind === 'unavailable'
	);
	const settingsDescription = $derived(describeSettings(settings.storage));
	const libraryDescription = $derived(describe(library.storage, LIBRARY_MESSAGES));

	const shown = $derived(
		unavailable || settingsDescription !== undefined || libraryDescription !== undefined
	);

	function isUnread(status: StorageStatus): boolean {
		return status.kind === 'unread' || status.kind === 'unreadable';
	}
</script>

<!-- Spaced above and below, so the notices never touch a page that starts with full-width artwork. -->
<div role="status" class={['flex flex-col gap-3 px-4 sm:px-8', shown && 'py-3']}>
	{#if unavailable}
		{#await import('./NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="warning"
				title={m.storage_unavailable_title()}
				description={recovery.recoverable ? m.storage_recoverable() : m.storage_unavailable()}
			>
				{#if recovery.recoverable}
					<Button
						variant="tint"
						size="md"
						class="mt-2"
						onclick={() => {
							location.reload();
						}}
					>
						{m.action_reload()}
					</Button>
				{/if}
			</NoticeAlert>
		{/await}
	{/if}
	{#if settingsDescription !== undefined}
		{#await import('./NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="warning"
				title={m.storage_notice_title()}
				description={settingsDescription}
			>
				{#if settings.storage.kind === 'unread'}
					<Button
						variant="tint"
						size="md"
						class="mt-2"
						onclick={() => {
							void settings.readAgain();
						}}
					>
						{m.action_retry()}
					</Button>
				{/if}
			</NoticeAlert>
		{/await}
	{/if}
	{#if libraryDescription !== undefined}
		{#await import('./NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="warning"
				title={m.library_storage_notice_title()}
				description={libraryDescription}
			>
				{#if isUnread(library.storage)}
					<div class="mt-2 flex flex-wrap gap-2">
						{#if library.storage.kind === 'unread'}
							<Button
								variant="tint"
								size="md"
								onclick={() => {
									void library.readAgain();
								}}
							>
								{m.action_retry()}
							</Button>
						{/if}
						{#await import('./StorageClearLibrary.svelte') then { default: StorageClearLibrary }}
							<StorageClearLibrary />
						{/await}
					</div>
				{/if}
			</NoticeAlert>
		{/await}
	{/if}
</div>
