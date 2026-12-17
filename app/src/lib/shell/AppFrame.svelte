<!--
@component
The app's frame around every page: a link that skips to the content, the main navigation (home,
the browse pages and the Library page) with the links to watch together and the Downloads and
Settings pages, the header with a Back button on a title's or a person's page and on the search
page (see `BackButton`: the latest page of the history that is neither this one nor a player's,
as it was left, its search, filters and sort included; home when there is none), the wordmark (plain branding, neither a
link nor focusable) and the search field (`search`), so it is on every page, the storage notice,
the failing-backups banner and the update banner, and the page in `<main>`. From 48 rem wide, the
navigation is a sidebar on the left, as on a TV's home screen, its links named on a wide screen
(80 rem, never in the TV layout) and narrowed to their icons, each with a tooltip, below; on narrow screens it is a bar at
the bottom, the three other links are icons at the header's end, and the search field takes a
row of its own under them. The wordmark tops the sidebar while it names its links; otherwise the
header shows it, only where it fits beside the search field (or the links, on narrow screens),
measured in rem, so the TV layout's larger rem counts. The header is a translucent surface over
the page's artwork. The frame keeps within the screen
border (the page scrolls under the header out of sight, the border above it included), and within
the system bars' safe-area insets on a platform that draws edge to edge: the header, the sidebar
and the page never sit under the status or navigation bar, and the bottom navigation's surface
reaches the screen's bottom edge (its own padding keeps its items above the navigation bar), but
stays above the screen border. The skip link, which Tab reaches, stays out of spatial navigation;
entering the sidebar with the arrows focuses the current page's link (see `spatial-navigation`).
The frame also keeps the browser's `theme-color` in step with the colour theme and the light or
dark theme in effect (the page background, see `page-background`). On the player's page
(`immersive`), the player covers the window: the header, the notice and the navigation are hidden.
-->
<script lang="ts">
	import {
		BottomNavigation,
		iconButtonVariants,
		Sidebar,
		SidebarItem,
		SkipNav,
		theme,
		Tooltip
	} from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { MediaQuery } from 'svelte/reactivity';
	import AllIcon from '~icons/mingcute/grid-line';
	import AnimeIcon from '~icons/mingcute/planet-line';
	import DownloadsIcon from '~icons/mingcute/download-2-line';
	import HomeIcon from '~icons/mingcute/home-4-line';
	import LibraryIcon from '~icons/mingcute/bookmarks-line';
	import MoviesIcon from '~icons/mingcute/movie-line';
	import SeriesIcon from '~icons/mingcute/tv-2-line';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import TogetherIcon from '~icons/mingcute/group-line';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { pageBackground } from '#lib/colour-themes/page-background.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { NOT_NAVIGABLE, SIDE_NAVIGATION } from '#lib/input/spatial-navigation.ts';
	import { DESTINATION_HREFS } from './destinations.ts';
	import UpdateBanner from '#lib/updates/UpdateBanner.svelte';
	import BackupFailingBanner from './BackupFailingBanner.svelte';
	import StorageNotice from './StorageNotice.svelte';
	import Wordmark from './Wordmark.svelte';

	let {
		immersive = false,
		search,
		children
	}: {
		immersive?: boolean;
		/** The search field, in the header. */
		search: Snippet;
		children: Snippet;
	} = $props();

	const settings = getSettings();
	const themeColor = $derived(pageBackground(settings.colourTheme, theme.resolved));

	const navigationId = $props.id();

	interface Destination {
		readonly id: string;
		readonly label: string;
		readonly href: ResolvedPathname;
		readonly icon: Snippet;
	}

	const destinations: readonly Destination[] = [
		{ id: 'home', label: m.navigation_home(), href: DESTINATION_HREFS.home, icon: homeIcon },
		{ id: 'all', label: m.navigation_all(), href: DESTINATION_HREFS.all, icon: allIcon },
		{
			id: 'movies',
			label: m.navigation_movies(),
			href: DESTINATION_HREFS.movies,
			icon: moviesIcon
		},
		{
			id: 'series',
			label: m.navigation_series(),
			href: DESTINATION_HREFS.series,
			icon: seriesIcon
		},
		{ id: 'anime', label: m.navigation_anime(), href: DESTINATION_HREFS.anime, icon: animeIcon },
		{
			id: 'library',
			label: m.navigation_library(),
			href: DESTINATION_HREFS.library,
			icon: libraryIcon
		}
	];

	/** Watch together, the Downloads and the Settings pages: links beside the navigation's. */
	const otherLinks: readonly Destination[] = [
		{
			id: 'together',
			label: m.navigation_together(),
			href: resolve('/together'),
			icon: togetherIcon
		},
		{
			id: 'downloads',
			label: m.navigation_downloads(),
			href: resolve('/downloads'),
			icon: downloadsIcon
		},
		{
			id: 'settings',
			label: m.navigation_settings(),
			href: resolve('/settings'),
			icon: settingsIcon
		}
	];

	/** The look of the current page's link among the header's icons. */
	const CURRENT_PAGE = 'aria-[current=page]:bg-active aria-[current=page]:text-fg';

	/**
	 * The pages a Back button leads away from: a title's (its seasons included), a person's, and
	 * the search page, which the first search opened.
	 */
	const DETAIL_ROUTES = ['/movie/', '/series/', '/person/'];

	const backShown = $derived(
		page.route.id === '/search' ||
			DETAIL_ROUTES.some((route) => page.route.id?.startsWith(route) === true)
	);

	/** Whether `link` leads to the current page (watch together's, its room's too). */
	function isCurrent(link: Destination): boolean {
		if (link.id === 'together') return page.url.pathname.startsWith(link.href);
		return page.url.pathname === link.href;
	}

	function linkId(link: Destination): string {
		return `${navigationId}-${link.id}`;
	}

	/** Where the navigation is a sidebar rather than a bar at the bottom. */
	const sidebarShown = new MediaQuery('min-width: 48rem');

	/**
	 * Where the sidebar has room to name its links: 80 rem wide, outside the TV layout. A media
	 * query's rem is the default font size, not the TV layout's larger one, which keeps a TV's
	 * window 48 rem wide whatever its CSS width (1280 px on many): a TV keeps the icons.
	 */
	const sidebarWide = new MediaQuery(
		'(min-width: 80rem) and (any-pointer: fine), (min-width: 80rem) and (any-pointer: coarse)'
	);

	/**
	 * The header widths, in rem without its padding, from which the wordmark fits: beside the
	 * search field, or on narrow screens, where the field has a row of its own, beside the links.
	 */
	const WORDMARK_BESIDE_SEARCH_WIDTH = 40;
	const WORDMARK_BESIDE_LINKS_WIDTH = 22;
	/** The room the Back button takes, in rem, when it shows. */
	const BACK_WIDTH = 3.5;

	let headerWidth = $state(0);
	const wordmarkInSidebar = $derived(sidebarShown.current && sidebarWide.current);
	const wordmarkShown = $derived(
		!wordmarkInSidebar &&
			headerWidth - (backShown ? BACK_WIDTH : 0) >=
				(sidebarShown.current ? WORDMARK_BESIDE_SEARCH_WIDTH : WORDMARK_BESIDE_LINKS_WIDTH)
	);

	/** The custom property of `<html>` holding the header's height, which scrolling keeps clear. */
	const HEADER_HEIGHT_PROPERTY = '--header-height';

	/**
	 * Keeps {@link headerWidth} in step with the header's, in rem (the root font size's), and
	 * {@link HEADER_HEIGHT_PROPERTY} with its height, which the density and the text size set.
	 */
	function measureHeader(header: HTMLElement): () => void {
		const root = document.documentElement;
		const observer = new ResizeObserver(([entry]) => {
			if (entry === undefined) return;
			const rem = Number.parseFloat(getComputedStyle(root).fontSize);
			headerWidth = entry.contentRect.width / rem;
			root.style.setProperty(HEADER_HEIGHT_PROPERTY, `${String(header.offsetHeight)}px`);
		});
		observer.observe(header);
		return () => {
			observer.disconnect();
			root.style.removeProperty(HEADER_HEIGHT_PROPERTY);
		};
	}
</script>

<svelte:head>
	<meta name="theme-color" content={themeColor} />
</svelte:head>

<div
	class={[
		'flex flex-col bg-background pt-[calc(env(safe-area-inset-top)+var(--screen-border-top))] pr-[calc(env(safe-area-inset-right)+var(--screen-border-right))] pl-[calc(env(safe-area-inset-left)+var(--screen-border-left))] text-fg md:flex-row',
		'min-h-dvh',
		immersive
			? 'pb-(--screen-border-bottom)'
			: 'pb-[calc(var(--spacing)*16+var(--screen-border-bottom)+env(safe-area-inset-bottom))] md:pb-[calc(var(--screen-border-bottom)+env(safe-area-inset-bottom))]'
	]}
>
	<SkipNav href="#content" class={NOT_NAVIGABLE}>{m.skip_to_content()}</SkipNav>
	{#if sidebarShown.current && !immersive}
		<div
			{...SIDE_NAVIGATION}
			data-always-in-view
			class="sticky top-[calc(env(safe-area-inset-top)+var(--screen-border-top))] z-30 h-[calc(100dvh-env(safe-area-inset-top)-env(safe-area-inset-bottom)-var(--screen-border-top)-var(--screen-border-bottom))] shrink-0 before:absolute before:inset-x-0 before:bottom-full before:h-(--screen-border-top) before:bg-background"
		>
			<Sidebar label={m.navigation_label()} collapsed={!sidebarWide.current}>
				{#snippet header({ collapsed })}
					{#if !collapsed}
						{@render wordmark()}
					{/if}
				{/snippet}
				{#each destinations as destination (destination.id)}
					{@render sidebarLink(destination)}
				{/each}
				{#snippet footer()}
					{#each otherLinks as link (link.id)}
						{@render sidebarLink(link)}
					{/each}
				{/snippet}
			</Sidebar>
		</div>
	{/if}
	<div class="flex min-w-0 flex-1 flex-col">
		<header
			hidden={immersive}
			data-always-in-view
			class="sticky top-[calc(env(safe-area-inset-top)+var(--screen-border-top))] z-30 flex flex-wrap items-center gap-2 border-b border-border glass px-4 py-2 before:absolute before:inset-x-0 before:bottom-full before:h-(--screen-border-top) before:bg-background sm:gap-x-4 sm:px-8 md:h-16 md:flex-nowrap md:py-0 md:touch:h-20"
			{@attach measureHeader}
		>
			{#if backShown}
				<!-- Loaded on demand: the first screen, home, has no Back button. -->
				{#await import('./BackButton.svelte') then { default: BackButton }}
					<BackButton />
				{/await}
			{/if}
			{#if wordmarkShown}
				{@render wordmark()}
			{/if}
			{#if !sidebarShown.current}
				<span class="ms-auto flex shrink-0 items-center gap-1">
					{#each otherLinks as link (link.id)}
						<Tooltip content={link.label}>
							{#snippet trigger(props)}
								<a
									{...props}
									href={link.href}
									aria-label={link.label}
									aria-current={isCurrent(link) ? 'page' : undefined}
									class={iconButtonVariants({ size: 'lg', className: CURRENT_PAGE })}
								>
									{@render link.icon()}
								</a>
							{/snippet}
						</Tooltip>
					{/each}
				</span>
			{/if}
			<!-- On narrow screens, a row of its own, under the links, with room to type. -->
			<div class="flex min-w-0 flex-1 justify-center max-md:basis-full">
				{@render search()}
			</div>
		</header>
		{#if !immersive}
			<StorageNotice />
			<BackupFailingBanner />
			<UpdateBanner />
		{/if}
		<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
			{@render children()}
		</main>
	</div>
	<BottomNavigation
		label={m.navigation_label()}
		class={immersive
			? 'hidden'
			: 'right-[calc(env(safe-area-inset-right)+var(--screen-border-right))] bottom-(--screen-border-bottom) left-[calc(env(safe-area-inset-left)+var(--screen-border-left))] md:hidden'}
		items={destinations.map((destination) => ({
			label: destination.label,
			href: destination.href,
			active: isCurrent(destination),
			icon: destination.icon
		}))}
	/>
</div>

<!-- Branding only: Home is in the navigation. Its text names the app once to assistive technology. -->
{#snippet wordmark()}
	<span class="shrink-0 cursor-default px-2 select-none">
		<Wordmark />
	</span>
{/snippet}

{#snippet sidebarLink(link: Destination)}
	<SidebarItem
		id={linkId(link)}
		href={link.href}
		label={link.label}
		active={isCurrent(link)}
		icon={link.icon}
	/>
{/snippet}

{#snippet homeIcon()}<HomeIcon aria-hidden="true" />{/snippet}
{#snippet allIcon()}<AllIcon aria-hidden="true" />{/snippet}
{#snippet moviesIcon()}<MoviesIcon aria-hidden="true" />{/snippet}
{#snippet seriesIcon()}<SeriesIcon aria-hidden="true" />{/snippet}
{#snippet animeIcon()}<AnimeIcon aria-hidden="true" />{/snippet}
{#snippet libraryIcon()}<LibraryIcon aria-hidden="true" />{/snippet}
{#snippet togetherIcon()}<TogetherIcon aria-hidden="true" />{/snippet}
{#snippet downloadsIcon()}<DownloadsIcon aria-hidden="true" />{/snippet}
{#snippet settingsIcon()}<SettingsIcon aria-hidden="true" />{/snippet}
