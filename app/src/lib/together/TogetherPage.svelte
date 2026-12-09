<!--
@component
The watch-together page (`/together`, and `/together/{code}` from an invite link): the room the
user is in, with its details and the way back to its player; or the form that joins one (the
invite's code, or a typed one). How to start a room is said below the form: from a title, or the
player. A different room's invite, while in a room, offers to leave it and join the other.
-->
<script lang="ts">
	import type { RoomCode } from '@stargazing/room-protocol';
	import { buttonVariants } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { watchHref } from '#lib/player/watch-links.ts';
	import JoinRoomForm from './JoinRoomForm.svelte';
	import RoomDetails from './RoomDetails.svelte';
	import { getTogether } from './together.svelte.ts';
	import TogetherProblem from './TogetherProblem.svelte';

	let { code }: { code?: RoomCode | undefined } = $props();

	const together = getTogether();

	const room = $derived(together.room);
	const otherRoom = $derived(room !== undefined && code !== undefined && room.code !== code);
</script>

<svelte:head>
	<title>{m.page_title({ page: m.together_heading() })}</title>
</svelte:head>

<section class="flex max-w-3xl flex-col gap-6 px-4 py-6 sm:px-8">
	<h1 class="text-2xl font-bold">{m.together_heading()}</h1>
	<TogetherProblem />

	{#if room !== undefined && !otherRoom}
		{#if room.media !== undefined}
			<div>
				<a href={watchHref(room.media)} class={buttonVariants({ variant: 'primary', size: 'lg' })}>
					{m.together_back_to_player()}
				</a>
			</div>
		{:else if room.status === 'joined'}
			<p class="text-md text-fg-2">{m.together_nothing_playing()}</p>
		{/if}
		<RoomDetails {room} />
	{:else}
		{#if otherRoom && room !== undefined}
			<p class="text-md text-fg-2">
				{m.together_in_other_room({ code: room.displayCode })}
			</p>
		{:else}
			<p class="max-w-prose text-md text-fg-2">{m.together_intro()}</p>
		{/if}
		<JoinRoomForm {code} />
		<p class="max-w-prose text-sm text-muted">{m.together_how_to_start()}</p>
	{/if}
</section>
