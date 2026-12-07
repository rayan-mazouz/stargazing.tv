<!--
@component
The title page's Trailer button. The dialog and its player are loaded on demand, the first time
the button is pressed (AGENTS.md, Performance), then opened.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import PlayIcon from '~icons/mingcute/play-circle-line';
	import type { Trailer } from '#lib/catalog/trailer.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type TrailerDialogComponent from './TrailerDialog.svelte';

	let { trailer, titleName }: { trailer: Trailer; titleName: string } = $props();

	let dialog: Promise<{ default: typeof TrailerDialogComponent }> | undefined = $state();
	let open = $state(false);
</script>

<Button
	variant="art"
	size="lg"
	class="min-h-12"
	onclick={() => {
		dialog ??= import('./TrailerDialog.svelte');
		open = true;
	}}
>
	<PlayIcon aria-hidden="true" />
	{m.action_trailer()}
</Button>

{#if dialog !== undefined}
	{#await dialog then { default: TrailerDialog }}
		<TrailerDialog {trailer} {titleName} bind:open />
	{/await}
{/if}
