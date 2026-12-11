<!--
@component
Starts a watch-together room (AGENTS.md, Watch together): creates one on the backend and joins
it, asking for a display name first when the user has none (a dialog with the name and Start).
`onStarted` runs once the room exists: the title page opens the player, whose movie or episode
becomes the room's. An icon-only button (`icon`) in the player. While a room starts or is joined,
it is off and says so; what went wrong shows in the app's frame.
-->
<script lang="ts">
	import { Button, IconButton } from 'horizon-design';
	import GroupIcon from '~icons/mingcute/group-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { getTogether } from './together.svelte.ts';

	let {
		onStarted,
		icon = false,
		class: className = ''
	}: { onStarted?: () => void; icon?: boolean; class?: string } = $props();

	const settings = getSettings();
	const together = getTogether();

	let asking = $state(false);
	/** How many times it asked: each time, the dialog starts afresh, with no name typed. */
	let asks = $state(0);

	async function start(): Promise<void> {
		if (await together.start()) onStarted?.();
	}

	const label = $derived(
		together.joining
			? m.together_connecting()
			: together.busy
				? m.together_starting()
				: m.together_start()
	);

	function press(): void {
		if (together.roomOpen) return;
		if (settings.displayName === undefined) {
			asking = true;
			asks++;
			return;
		}
		void start();
	}
</script>

{#if icon}
	<IconButton
		{label}
		variant="ghost"
		size="md"
		class={className}
		disabled={together.roomOpen}
		onclick={press}
	>
		<GroupIcon />
	</IconButton>
{:else}
	<Button variant="art" size="lg" class={className} disabled={together.roomOpen} onclick={press}>
		<GroupIcon aria-hidden="true" />
		{label}
	</Button>
{/if}

{#if asks > 0}
	{#await import('./StartRoomDialog.svelte') then { default: StartRoomDialog }}
		{#key asks}
			<StartRoomDialog
				bind:open={asking}
				onStart={() => {
					void start();
				}}
			/>
		{/key}
	{/await}
{/if}
