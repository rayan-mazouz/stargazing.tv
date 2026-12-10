<!--
@component
The search field, above the browse pages (All, Movies, Series, Anime) and the search page, in the
root layout so it stays the same field from one to the other: what is typed shows the search
page's results (movies, series and people) after a short pause, or at once on the keyboard's
search key (a TV's on-screen keyboard included). The first search from a browse page opens the
search page as a new history entry, at its top, so Back returns to that page; the next ones
replace it. The field keeps the focus and what the user typed meanwhile. It shows the query of
the search page's URL (going back or forward to it), and is empty on a browse page; leaving for
another page drops a search not sent yet.
-->
<script lang="ts">
	import { Input } from 'horizon-design';
	import SearchIcon from '~icons/mingcute/search-line';
	import { afterNavigate, beforeNavigate, goto, type NavigationTarget } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import {
		MAXIMUM_QUERY_LENGTH,
		querySearch,
		readQuery,
		SEARCH_DEBOUNCE_MS
	} from './search-query.ts';

	let { class: className = '' }: { class?: string } = $props();

	const SEARCH_ROUTE = '/search';

	let text = $state('');
	/** The query of the search this field started, until its navigation ends. */
	let sent: string | undefined;
	let pending: ReturnType<typeof setTimeout> | undefined;

	const onSearchPage = $derived(page.route.id === SEARCH_ROUTE);

	/** Whether `target` is the search this field started. */
	function isSent(target: NavigationTarget | null): boolean {
		return (
			sent !== undefined &&
			target?.route.id === SEARCH_ROUTE &&
			readQuery(target.url.searchParams) === sent
		);
	}

	function cancelPending(): void {
		clearTimeout(pending);
		pending = undefined;
	}

	beforeNavigate((navigation) => {
		if (isSent(navigation.to)) return;
		sent = undefined;
		cancelPending();
	});

	afterNavigate((navigation) => {
		// After its own search, the field keeps what the user has typed since.
		if (isSent(navigation.to)) {
			sent = undefined;
			return;
		}
		const target = navigation.to;
		text = target?.route.id === SEARCH_ROUTE ? readQuery(target.url.searchParams) : '';
	});

	/** Stops the pending search when the field goes away. */
	function stopPending(): () => void {
		return cancelPending;
	}

	function follow(): void {
		cancelPending();
		pending = setTimeout(() => {
			pending = undefined;
			void search();
		}, SEARCH_DEBOUNCE_MS);
	}

	async function search(): Promise<void> {
		const query = querySearch(text);
		// A blank query empties the search page; elsewhere it has nothing to search.
		if (query === '' && !onSearchPage) return;
		const opening = !onSearchPage;
		sent = readQuery(new URLSearchParams(query));
		await goto(query === '' ? resolve('/search') : resolve(`/search?${query}`), {
			replace: !opening,
			reset: false
		});
		if (opening) scrollTo({ top: 0, behavior: 'instant' });
	}
</script>

<form
	role="search"
	class={className}
	{@attach stopPending}
	onsubmit={(event) => {
		event.preventDefault();
		// The search key searches at once, unless the results shown are the field's already.
		if (pending === undefined && onSearchPage) return;
		cancelPending();
		void search();
	}}
>
	<Input
		class="w-full"
		type="search"
		size="lg"
		bind:value={text}
		maxlength={MAXIMUM_QUERY_LENGTH}
		aria-label={m.search_label()}
		placeholder={m.search_placeholder()}
		autocomplete="off"
		enterkeyhint="search"
		oninput={follow}
	>
		{#snippet start()}<SearchIcon aria-hidden="true" />{/snippet}
	</Input>
</form>
