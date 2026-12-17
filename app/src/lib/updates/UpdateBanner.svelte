<!--
@component
The update banner (`AGENTS.md`, What the interface shows): a newer release waiting for the user,
one downloading at the user's request, one ready to install with "Restart now", one waiting to
be installed until the player is closed (Android), one being installed or waiting for Android's
confirmation, or one whose download or installation failed. It sits under the header, in a live
region, so each change is announced. A check that found nothing, or failed before finding a
release, shows nothing here: the settings tell.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import UpdateActions from './UpdateActions.svelte';
	import { updateMessage } from './update-message.ts';
	import { getUpdates } from './update-state.svelte.ts';

	const updates = getUpdates();

	const message = $derived(updateMessage(updates.status));
	const shown = $derived.by(() => {
		const status = updates.status;
		switch (status.kind) {
			case 'available':
			case 'ready':
			case 'waiting':
			case 'installing':
			case 'confirming':
				return true;
			case 'downloading':
				return status.requested;
			case 'failed':
				return status.release !== undefined;
			case 'idle':
			case 'unsupported':
			case 'checking':
			case 'upToDate':
				return false;
			default: {
				const unknown: never = status;
				return unknown;
			}
		}
	});
</script>

<div role="status" class="contents">
	{#if shown && message !== undefined}
		{#await import('#lib/shell/NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="info"
				title={m.updates_banner_title()}
				description={message}
				class="mx-4 mt-3 sm:mx-8"
			>
				<div class="mt-2 flex flex-wrap gap-2 empty:hidden">
					<UpdateActions />
				</div>
			</NoticeAlert>
		{/await}
	{/if}
</div>
