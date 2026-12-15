<!--
@component
What a page or a list shows when it has nothing to show: an icon, a short heading, a line saying
what would appear there, and an action leading somewhere useful, centred in the space the content
would take. Announced as a status, so a list emptied by a search or a filter says so.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';

	let {
		icon,
		heading,
		text,
		action
	}: {
		icon: Snippet;
		heading: string;
		text?: string | undefined;
		action?: Snippet | undefined;
	} = $props();
</script>

<div
	role="status"
	class="flex flex-col items-center gap-3 rounded-xl border border-dashed border-border px-6 py-16 text-center"
>
	<span class="grid size-14 place-items-center rounded-full bg-surface text-muted [&>svg]:size-7">
		{@render icon()}
	</span>
	<p class="text-lg font-semibold text-fg">{heading}</p>
	{#if text !== undefined}
		<p class="max-w-prose text-md text-fg-2">{text}</p>
	{/if}
	{#if action !== undefined}
		<div class="mt-2">{@render action()}</div>
	{/if}
</div>
