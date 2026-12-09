<!--
@component
The Library page (AGENTS.md, What the interface shows): "continue watching" and the watchlist,
each a row, then the history of watched titles, the most recent first, as a grid that loads more
as the user reaches its end. Lists without titles are left out, and a library with nothing in it
says how it fills up.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
	import TitleGrid from '#lib/title/TitleGrid.svelte';
	import TitleRow from '#lib/title/TitleRow.svelte';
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
		<p class="max-w-prose px-4 text-lg text-fg-2 sm:px-8">{m.library_empty()}</p>
	{/if}
	{#if showsContinueWatching}
		<TitleRow
			heading={m.library_continue_watching()}
			list={lists.continueWatching.list}
			note={lists.continueWatchingNote}
			eager
		/>
	{/if}
	{#if showsWatchlist}
		<TitleRow heading={m.library_watchlist()} list={lists.watchlist} />
	{/if}
	{#if showsHistory}
		<section class="flex flex-col gap-3 px-4 sm:px-8" aria-labelledby="history-heading">
			<h2 id="history-heading" class="text-xl font-semibold">{m.library_history()}</h2>
			<TitleGrid list={lists.history} label={m.library_history()} />
		</section>
	{/if}
</div>
