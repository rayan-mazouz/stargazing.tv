<!--
@component
The search field, in the header of every page, a pill with its search button inside on its right
(a magnifier alone, with its tooltip, on a narrow screen): what is typed
shows the search page's results, among movies, series, anime and people, after a short pause.
The keyboard's search key (a TV's on-screen keyboard included) and the search button search at
once and move the focus to the button, which closes an on-screen keyboard and leaves a remote's
focus where Down reaches the results. The first search from another page opens the search page
as a new history entry, at its top, so Back returns to that page; the next ones replace it. The
field keeps the focus and what the user typed meanwhile. It shows the query of the search page's
URL (going back or forward to it), and is empty on any other page; leaving for another page drops
a search not sent yet. Focusing it starts loading the search's understanding (see
`search-understanding`), so the first search doesn't wait for it.
-->
<script lang="ts">
	import { Button, Input, Tooltip } from 'horizon-design';
	import { MediaQuery } from 'svelte/reactivity';
	import SearchIcon from '~icons/mingcute/search-line';
	import { afterNavigate, beforeNavigate, goto, type NavigationTarget } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { SearchUnderstanding } from './understanding/search-understanding.ts';
	import {
		MAXIMUM_QUERY_LENGTH,
		querySearch,
		readQuery,
		SEARCH_DEBOUNCE_MS
	} from './search-query.ts';

	let {
		understanding,
		class: className = ''
	}: { understanding: Pick<SearchUnderstanding, 'index'>; class?: string } = $props();

	const SEARCH_ROUTE = '/search';

	const buttonId = $props.id();

	/** Where the search button shows its icon alone (Tailwind's `max-sm`), and so its tooltip. */
	const iconOnly = new MediaQuery('width < 40rem');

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
	onfocusin={() => {
		void understanding.index();
	}}
	onsubmit={(event) => {
		event.preventDefault();
		// Out of the field, an on-screen keyboard closes: the user is done typing.
		document.getElementById(buttonId)?.focus();
		// Unless the results shown are the field's already, the search runs at once.
		if (pending === undefined && onSearchPage) return;
		cancelPending();
		void search();
	}}
>
	<Input
		class="rounded-full ps-4 pe-1"
		type="search"
		size="lg"
		bind:value={text}
		maxlength={MAXIMUM_QUERY_LENGTH}
		aria-label={m.search_label()}
		placeholder={m.search_label()}
		autocomplete="off"
		enterkeyhint="search"
		oninput={follow}
	>
		{#snippet start()}<SearchIcon aria-hidden="true" class="max-sm:hidden" />{/snippet}
		{#snippet end()}
			<Tooltip content={m.search_action()} triggerId={buttonId} disabled={!iconOnly.current}>
				{#snippet trigger(props)}
					<Button
						{...props}
						id={buttonId}
						type="submit"
						variant="tint"
						size="md"
						pill
						class="shrink-0 px-4 max-sm:w-control-md max-sm:px-0"
					>
						<!-- On a narrow screen, the field keeps the room: the button shows a magnifier alone. -->
						<SearchIcon aria-hidden="true" class="text-current! sm:hidden" />
						<span class="max-sm:sr-only">{m.search_action()}</span>
					</Button>
				{/snippet}
			</Tooltip>
		{/snippet}
	</Input>
</form>
