<!--
@component
The end of a paged list: skeletons while a page loads, the error with a retry action when one
fails, and the element that loads the next page as it comes near the screen. Every list of titles
ends with it.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import type { ListItem } from '#lib/catalog/list-cursor.ts';
	import { catalogErrorMessage } from '#lib/shell/catalog-error-message.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import TitleCardSkeleton from './TitleCardSkeleton.svelte';
	import type { PagedList } from './paged-list.svelte.ts';
	import { whenNear, type Nearness } from './when-near.ts';

	let {
		list,
		skeletons,
		nearness,
		itemClass = ''
	}: {
		list: PagedList<ListItem>;
		/** How many skeleton cards stand for a loading page. */
		skeletons: number;
		nearness: Nearness;
		/** The classes each skeleton takes, as the list's items do. */
		itemClass?: string;
	} = $props();
</script>

{#if list.status.kind === 'loading'}
	{#each { length: skeletons }, index (index)}
		<li class={itemClass}><TitleCardSkeleton /></li>
	{/each}
{:else if list.status.kind === 'failed'}
	{@const status = list.status}
	<li class="flex min-w-56 flex-col items-start justify-center gap-2 p-4" role="status">
		<p class="text-md text-fg-2">{catalogErrorMessage(status.error)}</p>
		{#if status.canRetry}
			<Button variant="default" size="lg" onclick={list.retry}>{m.action_retry()}</Button>
		{/if}
	</li>
{:else if list.status.kind === 'idle'}
	<li
		class="size-px shrink-0"
		aria-hidden="true"
		{@attach whenNear(() => void list.loadMore(), nearness)}
	></li>
{/if}
