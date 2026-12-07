<!--
@component
The landing page: what stargazing.tv is, over the night sky, with the way to the downloads; then
its main features, its privacy, and the way to the downloads again. There are no screenshots yet:
the page shows the app's features in words and icons only.
-->
<script lang="ts">
	import { buttonVariants, Card } from 'horizon-design';
	import type { Component } from 'svelte';
	import type { SVGAttributes } from 'svelte/elements';
	import AndroidIcon from '~icons/mingcute/android-2-fill';
	import AppleIcon from '~icons/mingcute/apple-fill';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import FolderIcon from '~icons/mingcute/folder-check-line';
	import GameIcon from '~icons/mingcute/game-2-line';
	import GroupIcon from '~icons/mingcute/group-3-line';
	import LinuxIcon from '~icons/mingcute/linux-fill';
	import MovieIcon from '~icons/mingcute/movie-line';
	import SubtitleIcon from '~icons/mingcute/subtitle-line';
	import ShieldIcon from '~icons/mingcute/safe-shield-line';
	import FileDownloadIcon from '~icons/mingcute/file-download-line';
	import TvIcon from '~icons/mingcute/tv-2-line';
	import WindowsIcon from '~icons/mingcute/windows-fill';
	import { localizedPath } from '#lib/frame/links.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import NightSky from '#lib/frame/NightSky.svelte';

	/** One feature: its icon, title and text. */
	interface Feature {
		readonly id: string;
		readonly icon: Component<SVGAttributes<SVGSVGElement>>;
		readonly title: string;
		readonly text: string;
	}

	const features: readonly Feature[] = $derived([
		{
			id: 'browse',
			icon: MovieIcon,
			title: m.feature_browse_title(),
			text: m.feature_browse_text()
		},
		{
			id: 'player',
			icon: SubtitleIcon,
			title: m.feature_player_title(),
			text: m.feature_player_text()
		},
		{
			id: 'together',
			icon: GroupIcon,
			title: m.feature_together_title(),
			text: m.feature_together_text()
		},
		{
			id: 'library',
			icon: FolderIcon,
			title: m.feature_library_title(),
			text: m.feature_library_text()
		},
		{
			id: 'inputs',
			icon: GameIcon,
			title: m.feature_inputs_title(),
			text: m.feature_inputs_text()
		},
		{
			id: 'downloads',
			icon: FileDownloadIcon,
			title: m.feature_downloads_title(),
			text: m.feature_downloads_text()
		}
	]);

	const downloadPath = $derived(localizedPath('/download'));
</script>

<div class="relative isolate overflow-hidden">
	<NightSky />
	<section aria-labelledby="landing-title">
		<div class="mx-auto max-w-6xl px-4 pt-20 pb-28 sm:px-6 sm:pt-32 sm:pb-36">
			<h1
				id="landing-title"
				class="max-w-4xl text-display-sm font-bold text-balance sm:text-display-lg"
			>
				{m.landing_title()}
			</h1>
			<p class="mt-6 max-w-2xl text-xl text-pretty text-fg-2">{m.landing_intro()}</p>
			<div class="mt-10 flex flex-wrap gap-3">
				<a
					href={downloadPath}
					class={buttonVariants({ variant: 'primary', size: 'lg', pill: true })}
				>
					<DownloadIcon aria-hidden="true" />
					{m.landing_download()}
				</a>
				<a href="#features" class={buttonVariants({ variant: 'default', size: 'lg', pill: true })}>
					{m.landing_see_features()}
				</a>
			</div>
			<p class="mt-10 flex flex-wrap items-center gap-x-4 gap-y-2 text-md text-muted">
				<span class="flex items-center gap-3 text-fg-2 [&_svg]:size-5" aria-hidden="true">
					<WindowsIcon />
					<AppleIcon />
					<LinuxIcon />
					<AndroidIcon />
					<TvIcon />
				</span>
				{m.landing_platforms()}
			</p>
		</div>
	</section>

	<section id="features" aria-labelledby="features-title" class="scroll-mt-24">
		<div class="mx-auto max-w-6xl px-4 pb-16 sm:px-6">
			<h2 id="features-title" class="max-w-2xl text-3xl font-bold text-balance sm:text-4xl">
				{m.features_title()}
			</h2>
			<ul class="mt-10 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
				{#each features as feature (feature.id)}
					<li class="flex">
						<Card class="flex-1 bg-surface/75 reduced-transparency:bg-surface">
							<span
								class="grid size-11 place-items-center rounded-lg bg-primary-subtle text-primary"
							>
								<feature.icon class="size-5.5" aria-hidden="true" />
							</span>
							<h3 class="mt-4 text-xl font-semibold">{feature.title}</h3>
							<p class="mt-2 text-md text-fg-2">{feature.text}</p>
						</Card>
					</li>
				{/each}
			</ul>
		</div>
	</section>
</div>

<section aria-labelledby="privacy-title">
	<div class="mx-auto max-w-6xl px-4 py-16 sm:px-6">
		<div
			class="flex flex-col gap-4 rounded-xl border border-border bg-surface p-8 inset-shadow-highlight sm:flex-row sm:items-center sm:gap-6"
		>
			<span
				class="grid size-14 shrink-0 place-items-center rounded-xl bg-success-subtle text-success"
			>
				<ShieldIcon class="size-7" aria-hidden="true" />
			</span>
			<div>
				<h2 id="privacy-title" class="text-2xl font-bold">{m.privacy_title()}</h2>
				<p class="mt-2 max-w-3xl text-lg text-fg-2">{m.privacy_text()}</p>
			</div>
		</div>
	</div>
</section>

<section aria-labelledby="closing-title">
	<div class="mx-auto flex max-w-6xl flex-col items-start gap-4 px-4 pt-8 pb-24 sm:px-6">
		<h2 id="closing-title" class="text-3xl font-bold">{m.closing_title()}</h2>
		<p class="text-lg text-fg-2">{m.closing_text()}</p>
		<a href={downloadPath} class={buttonVariants({ variant: 'primary', size: 'lg', pill: true })}>
			<DownloadIcon aria-hidden="true" />
			{m.landing_download()}
		</a>
	</div>
</section>
