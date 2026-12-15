<!--
@component
The Library page (AGENTS.md, What the interface shows): "continue watching", the watchlist, and
the history of watched titles (the most recent first), each a grid that loads more as the user
reaches its end, so every title in the library can be reached. Lists without titles are left out, and a library with nothing in it
says how it fills up.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import LibraryIcon from '~icons/mingcute/bookmarks-line';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';
	import EmptyState from '#lib/shell/EmptyState.svelte';
	import TitleGrid from '#lib/title/TitleGrid.svelte';
	import { isEmptyList, LibraryLists } from './library-lists.svelte.ts';
	import { getLibrary } from './library-state.svelte.ts';
	import type { LibraryCatalog } from './library-titles.ts';

	let { catalog }: { catalog: LibraryCatalog } = $props();

	const library = getLibrary();
	// The root layout's catalog never changes.
	// svelte-ignore state_referenced_locally
	const lists = new LibraryLists(library, catalog);

	const showsContinueWatching = $derived(
		library.continueWatching.length > 0 && !isEmptyList(lists.continueWatching.list)
	);
	const showsWatchlist = $derived(library.watchlist.length > 0 && !isEmptyList(lists.watchlist));
	const showsHistory = $derived(library.history.length > 0 && !isEmptyList(lists.history));
</script>

<svelte:head>
	<title>{m.page_title({ page: m.navigation_library() })}</title>
</svelte:head>

<div class="flex flex-col gap-10 py-8">
	<h1 class="px-4 text-3xl font-bold sm:px-8">{m.navigation_library()}</h1>
	{#if !showsContinueWatching && !showsWatchlist && !showsHistory}
		<div class="px-4 sm:px-8">
			<EmptyState heading={m.library_empty()} text={m.library_empty_hint()}>
				{#snippet icon()}<LibraryIcon aria-hidden="true" />{/snippet}
				{#snippet action()}
					<a
						href={resolve('/[category=browse-category]', { category: 'all' })}
						class={buttonVariants({ variant: 'primary', size: 'lg' })}
					>
						{m.action_browse_titles()}
					</a>
				{/snippet}
			</EmptyState>
		</div>
	{/if}
	{#if showsContinueWatching}
		<section class="flex flex-col gap-4 px-4 sm:px-8" aria-labelledby="continue-heading">
			<h2 id="continue-heading" class="text-xl font-semibold">{m.library_continue_watching()}</h2>
			<TitleGrid
				list={lists.continueWatching.list}
				label={m.library_continue_watching()}
				note={lists.continueWatchingNote}
			/>
		</section>
	{/if}
	{#if showsWatchlist}
		<section class="flex flex-col gap-4 px-4 sm:px-8" aria-labelledby="watchlist-heading">
			<h2 id="watchlist-heading" class="text-xl font-semibold">{m.library_watchlist()}</h2>
			<TitleGrid list={lists.watchlist} label={m.library_watchlist()} />
		</section>
	{/if}
	{#if showsHistory}
		<section class="flex flex-col gap-4 px-4 sm:px-8" aria-labelledby="history-heading">
			<h2 id="history-heading" class="text-xl font-semibold">{m.library_history()}</h2>
			<TitleGrid list={lists.history} label={m.library_history()} />
		</section>
	{/if}
</div>
