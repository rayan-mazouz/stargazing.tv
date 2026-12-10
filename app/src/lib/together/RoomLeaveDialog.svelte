<!--
@component
The confirmation of leaving a room by going back (see `RoomBackGuard`), apart from the guard so
the dialog's code loads only the first time it asks. Confirming leaves the room, then goes back;
cancelling stays.
-->
<script lang="ts">
	import { AlertDialog } from 'horizon-design';
	import { getInput } from '#lib/input/input-controller.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getTogether } from './together.svelte.ts';

	let { open = $bindable() }: { open: boolean } = $props();

	const input = getInput();
	const together = getTogether();
</script>

<AlertDialog
	title={m.together_leave_question()}
	description={m.together_leave_description()}
	cancelLabel={m.together_stay()}
	actionLabel={m.together_leave()}
	{open}
	onOpenChange={(details: { open: boolean }) => {
		open = details.open;
	}}
	onAction={() => {
		together.leave();
		input.goBack();
	}}
/>
