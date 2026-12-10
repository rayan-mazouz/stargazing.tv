<!--
@component
The display name asked before starting a room, when the user has none (see `StartRoomButton`):
the name and Start, apart from the button so the dialog's code loads only the first time it
asks. `onStart` runs once the name is saved, the dialog closing.
-->
<script lang="ts">
	import { Button, Dialog } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import DisplayNameField from './DisplayNameField.svelte';
	import { saveDisplayName } from './display-name-draft.ts';
	import { getTogether } from './together.svelte.ts';

	let { open = $bindable(), onStart }: { open: boolean; onStart: () => void } = $props();

	const settings = getSettings();
	const together = getTogether();

	const formId = $props.id();
	let name = $state('');

	function startWithName(event: SubmitEvent): void {
		event.preventDefault();
		if (together.roomOpen || !saveDisplayName(settings, name)) return;
		open = false;
		onStart();
	}
</script>

<Dialog
	title={m.together_start()}
	description={m.together_start_description()}
	closeLabel={m.action_close()}
	{open}
	onOpenChange={(details: { open: boolean }) => {
		open = details.open;
	}}
>
	<form id={formId} class="flex flex-col gap-4" onsubmit={startWithName} novalidate>
		<DisplayNameField bind:value={name} />
	</form>
	{#snippet footer()}
		<Button type="submit" form={formId} variant="primary" size="lg">
			{m.together_start_room()}
		</Button>
	{/snippet}
</Dialog>
