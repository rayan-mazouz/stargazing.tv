<!--
@component
The notice that settings aren't being saved (AGENTS.md, Library): no storage on this device, the
last write failed, or the stored settings couldn't be read, with the actions that read them again
(after a storage failure) or reset them. It
sits under the header, in a live region, so it is announced when it appears.
-->
<script lang="ts">
	import { Alert, Button } from 'horizon-design';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { m } from '#lib/i18n/messages/messages.js';

	const settings = getSettings();

	const description = $derived.by(() => {
		const storage = settings.storage;
		switch (storage.kind) {
			case 'saving':
				return undefined;
			case 'unavailable':
				return m.storage_unavailable();
			case 'failing':
				return storage.error.kind === 'full' ? m.storage_full() : m.storage_failing();
			case 'unread':
				return m.storage_unread();
			case 'unreadable':
				return storage.error.kind === 'unsupportedVersion'
					? m.storage_other_version({
							found: String(storage.error.found),
							expected: String(storage.error.expected)
						})
					: m.storage_unreadable();
			default: {
				const unknownKind: never = storage;
				return unknownKind;
			}
		}
	});
</script>

<div role="status" class="contents">
	{#if description !== undefined}
		<Alert
			variant="warning"
			title={m.storage_notice_title()}
			{description}
			class="mx-4 mt-3 sm:mx-8"
		>
			{#if settings.storage.kind === 'unread' || settings.storage.kind === 'unreadable'}
				<div class="mt-2 flex flex-wrap gap-2">
					{#if settings.storage.kind === 'unread'}
						<Button
							variant="default"
							size="md"
							onclick={() => {
								void settings.readAgain();
							}}
						>
							{m.action_retry()}
						</Button>
					{/if}
					<Button
						variant="default"
						size="md"
						onclick={() => {
							settings.reset();
						}}
					>
						{m.storage_reset()}
					</Button>
				</div>
			{/if}
		</Alert>
	{/if}
</div>
