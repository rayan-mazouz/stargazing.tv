<!--
@component
A room as its participants see it (AGENTS.md, What the interface shows): its code, the invite
link (to copy) and its QR code for phones in the same room, with the reminder that whoever has
the code joins; who is in it (this participant marked, anyone loading marked); and Leave. While
the connection is down it says so.
-->
<script lang="ts">
	import { Badge, Button, Clipboard, QrCode } from 'horizon-design';
	import { formatInteger } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { Room } from './room/room.svelte.ts';
	import { getTogether } from './together.svelte.ts';

	let { room, headingLevel = 2 }: { room: Room; headingLevel?: 2 | 3 } = $props();

	const together = getTogether();
	const headingId = $props.id();

	/** The size of the QR code, in CSS pixels: readable by a phone a metre or two away. */
	const QR_CODE_SIZE = 192;
</script>

<section class="flex flex-col gap-6" aria-labelledby={headingId}>
	<div class="flex flex-col gap-1">
		<svelte:element this={`h${String(headingLevel)}`} id={headingId} class="text-xl font-semibold">
			{m.together_room_heading()}
		</svelte:element>
		<p class="text-md text-fg-2">
			{m.together_code_label()}
			<span class="font-mono text-2xl font-semibold tracking-wider text-fg">
				{room.displayCode}
			</span>
		</p>
		{#if room.status === 'connecting'}
			<p class="text-sm text-muted">{m.together_connecting()}</p>
		{:else if room.status === 'reconnecting'}
			<p class="text-sm text-muted">{m.together_notice_reconnecting()}</p>
		{/if}
	</div>

	<div class="flex flex-col gap-4 sm:flex-row sm:items-start">
		<div class="flex min-w-0 flex-1 flex-col gap-2">
			<Clipboard
				value={room.inviteLink}
				label={m.together_invite_link()}
				translations={{
					triggerLabel: (copied: boolean) =>
						copied ? m.together_invite_copied() : m.together_invite_copy()
				}}
			/>
			<p class="text-sm text-muted">{m.together_invite_warning()}</p>
		</div>
		<QrCode value={room.inviteLink} label={m.together_qr_label()} size={QR_CODE_SIZE} />
	</div>

	<div class="flex flex-col gap-2">
		<svelte:element this={`h${String(headingLevel + 1)}`} class="text-lg font-semibold">
			{m.together_participants({ count: formatInteger(room.participants.length) })}
		</svelte:element>
		<ul class="flex flex-col gap-1">
			{#each room.participants as participant (participant.id)}
				<li class="flex flex-wrap items-center gap-2 text-md">
					<span class="font-medium">{participant.displayName}</span>
					{#if participant.id === room.self}
						<Badge>{m.together_you()}</Badge>
					{/if}
					{#if participant.buffering}
						<span class="text-sm text-muted">{m.together_loading()}</span>
					{/if}
				</li>
			{/each}
		</ul>
	</div>

	<div>
		<Button
			variant="tint"
			size="lg"
			onclick={() => {
				together.leave();
			}}
		>
			{m.together_leave()}
		</Button>
	</div>
</section>
