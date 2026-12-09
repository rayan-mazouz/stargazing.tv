<!--
@component
Starts a watch-together room (AGENTS.md, Watch together): creates one on the backend and joins
it, asking for a display name first when the user has none (a dialog with the name and Start).
`onStarted` runs once the room exists: the title page opens the player, whose movie or episode
becomes the room's. An icon-only button (`icon`) in the player. While a room starts or is joined,
it is off and says so; what went wrong shows in the app's frame.
-->
<script lang="ts">
	import { Button, Dialog, IconButton } from 'horizon-design';
	import GroupIcon from '~icons/mingcute/group-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import DisplayNameField from './DisplayNameField.svelte';
	import { saveDisplayName } from './display-name-draft.ts';
	import { getTogether } from './together.svelte.ts';

	let {
		onStarted,
		icon = false,
		class: className = ''
	}: { onStarted?: () => void; icon?: boolean; class?: string } = $props();

	const settings = getSettings();
	const together = getTogether();

	const formId = $props.id();
	let asking = $state(false);
	let name = $state('');

	async function start(): Promise<void> {
		if (await together.start()) onStarted?.();
	}

	const label = $derived(
		together.busy
			? m.together_starting()
			: together.entering
				? m.together_connecting()
				: m.together_start()
	);

	function press(): void {
		if (together.roomOpen) return;
		if (settings.displayName === undefined) {
			name = '';
			asking = true;
			return;
		}
		void start();
	}

	function startWithName(event: SubmitEvent): void {
		event.preventDefault();
		if (together.roomOpen || !saveDisplayName(settings, name)) return;
		asking = false;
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

<Dialog
	title={m.together_start()}
	description={m.together_start_description()}
	closeLabel={m.action_close()}
	open={asking}
	onOpenChange={(details: { open: boolean }) => {
		asking = details.open;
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
