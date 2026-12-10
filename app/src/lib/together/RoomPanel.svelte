<!--
@component
The room in the player (AGENTS.md, What the interface shows): outside a room, the button that
starts one with what plays; in a room, a panel with its details (the code, the invite link and its
QR code, who is in it, Leave). The player closes the panel when the room goes away (see
`PlayerScreen.roomGone`), and focuses the button that takes its trigger's place.
-->
<script lang="ts">
	import { iconButtonVariants, Sheet } from 'horizon-design';
	import GroupIcon from '~icons/mingcute/group-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import RoomDetails from './RoomDetails.svelte';
	import StartRoomButton from './StartRoomButton.svelte';
	import { getTogether } from './together.svelte.ts';

	let {
		open,
		onOpenChange,
		triggerClass
	}: { open: boolean; onOpenChange: (open: boolean) => void; triggerClass: string } = $props();

	const together = getTogether();
</script>

<div class="contents" data-player-room>
	{#if together.room === undefined}
		<StartRoomButton icon class={triggerClass} />
	{:else}
		<Sheet
			title={m.together_heading()}
			closeLabel={m.action_close()}
			triggerLabel={m.together_room_heading()}
			triggerClass={iconButtonVariants({ variant: 'ghost', size: 'md', className: triggerClass })}
			side="right"
			frosted
			{open}
			onOpenChange={(details: { open: boolean }) => {
				onOpenChange(details.open);
			}}
		>
			{#snippet triggerIcon()}<GroupIcon />{/snippet}
			<RoomDetails room={together.room} headingLevel={3} />
		</Sheet>
	{/if}
</div>
