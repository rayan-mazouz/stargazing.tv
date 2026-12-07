<!--
@component
The download page: the latest release's builds, those for the visitor's device first, then every
platform with its builds and how to install them. Before the first release, it says the first
release is coming, and still shows each platform's requirements and install steps.
-->
<script lang="ts">
	import { Alert } from 'horizon-design';
	import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
	import NightSky from '#lib/frame/NightSky.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { ReleaseManifest } from '#lib/releases/release-manifest.ts';
	import PlatformSection from './PlatformSection.svelte';
	import { PLATFORMS } from './release-builds.ts';
	import SuggestedDownloads from './SuggestedDownloads.svelte';

	let {
		repository,
		release
	}: {
		/** The repository whose releases hold the builds. */
		repository: ReleasesRepository;
		/** The latest release, or `undefined` before the first. */
		release: ReleaseManifest | undefined;
	} = $props();
</script>

<div class="relative isolate overflow-hidden">
	<NightSky />
	<div class="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-16 pb-12 sm:px-6 sm:pt-24">
		<h1 class="text-4xl font-bold text-balance sm:text-display-sm">{m.download_heading()}</h1>
		<p class="max-w-2xl text-xl text-pretty text-fg-2">{m.download_intro()}</p>
		{#if release === undefined}
			<Alert
				variant="info"
				title={m.download_coming_title()}
				description={m.download_coming_text()}
				class="max-w-2xl"
			/>
		{:else}
			<p class="text-md text-muted">
				{m.download_release({ version: release.release })}
			</p>
			<div class="max-w-3xl">
				<SuggestedDownloads {repository} {release} />
			</div>
		{/if}
	</div>
</div>

<section aria-labelledby="all-platforms" class="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
	<h2 id="all-platforms" class="text-3xl font-bold">{m.download_all_heading()}</h2>
	<ul class="mt-6 grid gap-4 lg:grid-cols-2">
		{#each PLATFORMS as platform (platform)}
			<li class="flex [&>section]:flex-1">
				<PlatformSection {repository} {platform} {release} />
			</li>
		{/each}
	</ul>
</section>
