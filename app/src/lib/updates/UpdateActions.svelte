<!--
@component
The action an update's status calls for, if any: "Update" for a release waiting for the user (or
whose download or installation failed, to try again), "Restart now" for a downloaded release on
desktop. Shared by the update banner and the settings.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getUpdates } from './update-state.svelte.ts';

	const updates = getUpdates();
	const status = $derived(updates.status);
</script>

{#if status.kind === 'available' || (status.kind === 'failed' && status.release !== undefined)}
	<Button
		variant="tint"
		size="md"
		onclick={() => {
			void updates.update();
		}}
	>
		{status.kind === 'failed' ? m.action_retry() : m.updates_action_update()}
	</Button>
{:else if status.kind === 'ready'}
	<Button
		variant="tint"
		size="md"
		onclick={() => {
			void updates.restart();
		}}
	>
		{m.updates_action_restart()}
	</Button>
{/if}
