<!--
@component
The app's frame around every page: a link that skips to the content, the header with the wordmark
and the main navigation (a bar at the bottom on narrow screens), the storage notice, the page in
`<main>`, and a footer linking to the About page. The header is a translucent surface over the
page's artwork. It also keeps the browser's `theme-color` in step with the theme in effect, from
horizon-design's token values.
-->
<script lang="ts">
	import {
		BottomNavigation,
		buttonVariants,
		iconButtonVariants,
		SkipNav,
		theme,
		Tooltip
	} from 'horizon-design';
	import { tokenValues } from 'horizon-design/tokens';
	import type { Snippet } from 'svelte';
	import AnimeIcon from '~icons/mingcute/planet-line';
	import HomeIcon from '~icons/mingcute/home-4-line';
	import MoviesIcon from '~icons/mingcute/movie-line';
	import SearchIcon from '~icons/mingcute/search-line';
	import SeriesIcon from '~icons/mingcute/tv-2-line';
	import SettingsIcon from '~icons/mingcute/settings-3-line';
	import { resolve } from '$app/paths';
	import type { ResolvedPathname } from '$app/types';
	import { page } from '$app/state';
	import { m } from '#lib/i18n/messages/messages.js';
	import StorageNotice from './StorageNotice.svelte';
	import Wordmark from './Wordmark.svelte';

	let { children }: { children: Snippet } = $props();

	const themeColor = $derived(tokenValues[theme.resolved].background.hex);

	interface Destination {
		readonly label: string;
		readonly href: ResolvedPathname;
		readonly icon: Snippet;
	}

	const destinations: readonly Destination[] = [
		{ label: m.navigation_home(), href: resolve('/'), icon: homeIcon },
		{
			label: m.navigation_movies(),
			href: resolve('/[category=browse-category]', { category: 'movies' }),
			icon: moviesIcon
		},
		{
			label: m.navigation_series(),
			href: resolve('/[category=browse-category]', { category: 'series' }),
			icon: seriesIcon
		},
		{
			label: m.navigation_anime(),
			href: resolve('/[category=browse-category]', { category: 'anime' }),
			icon: animeIcon
		},
		{ label: m.navigation_search(), href: resolve('/search'), icon: searchIcon }
	];

	const settingsHref = resolve('/settings');

	function isCurrent(href: string): boolean {
		return page.url.pathname === href;
	}
</script>

<svelte:head>
	<meta name="theme-color" content={themeColor} />
</svelte:head>

<div class="flex min-h-dvh flex-col bg-background pb-16 text-fg md:pb-0">
	<SkipNav href="#content">{m.skip_to_content()}</SkipNav>
	<header
		class="sticky top-0 z-30 flex items-center gap-4 border-b border-border glass px-4 py-2 sm:px-8"
	>
		<a
			href={resolve('/')}
			class={buttonVariants({ variant: 'ghost', size: 'lg', className: 'min-h-12 px-2' })}
		>
			<Wordmark />
		</a>
		<nav aria-label={m.navigation_label()} class="hidden md:block">
			<ul class="flex items-center gap-1">
				{#each destinations as destination (destination.href)}
					<li>
						<a
							href={destination.href}
							aria-current={isCurrent(destination.href) ? 'page' : undefined}
							class={buttonVariants({
								variant: 'ghost',
								size: 'lg',
								className: 'min-h-12 aria-[current=page]:bg-active aria-[current=page]:text-fg'
							})}
						>
							{destination.label}
						</a>
					</li>
				{/each}
			</ul>
		</nav>
		<span class="ms-auto">
			<Tooltip content={m.navigation_settings()}>
				{#snippet trigger(props)}
					<a
						{...props}
						href={settingsHref}
						aria-label={m.navigation_settings()}
						aria-current={isCurrent(settingsHref) ? 'page' : undefined}
						class={iconButtonVariants({
							size: 'lg',
							className: 'size-12 aria-[current=page]:bg-active aria-[current=page]:text-fg'
						})}
					>
						<SettingsIcon aria-hidden="true" />
					</a>
				{/snippet}
			</Tooltip>
		</span>
	</header>
	<StorageNotice />
	<main id="content" tabindex="-1" class="flex-1 focus-visible:outline-none">
		{@render children()}
	</main>
	<footer class="flex flex-wrap items-center gap-4 border-t border-border px-4 py-6 sm:px-8">
		<a href={resolve('/about')} class={buttonVariants({ variant: 'link', size: 'lg' })}>
			{m.navigation_about()}
		</a>
	</footer>
	<BottomNavigation
		label={m.navigation_label()}
		class="md:hidden"
		items={destinations.map((destination) => ({
			label: destination.label,
			href: destination.href,
			active: isCurrent(destination.href),
			icon: destination.icon
		}))}
	/>
</div>

{#snippet homeIcon()}<HomeIcon />{/snippet}
{#snippet moviesIcon()}<MoviesIcon />{/snippet}
{#snippet seriesIcon()}<SeriesIcon />{/snippet}
{#snippet animeIcon()}<AnimeIcon />{/snippet}
{#snippet searchIcon()}<SearchIcon />{/snippet}
