<!--
@component
The builds for the visitor's device, first on the download page: once the page is shown, the
visitor's platform is guessed (see `#lib/releases/visitor-platform`), and its builds are offered,
its installer as the primary action. When the platform can't be told or has no build, the
visitor is pointed to the full list below, which always holds every build. The box keeps its
height either way, so the page doesn't shift when the guess arrives.
-->
<script lang="ts">
	import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { ReleaseManifest } from '#lib/releases/release-manifest.ts';
	import { VisitorPlatform } from '#lib/releases/visitor-platform.svelte.ts';
	import BuildLinks from './BuildLinks.svelte';
	import PlatformIcon from './PlatformIcon.svelte';
	import { buildsFor, platformName } from './release-builds.ts';

	let { repository, release }: { repository: ReleasesRepository; release: ReleaseManifest } =
		$props();

	const visitor = new VisitorPlatform();
	const platform = $derived(visitor.platform);
	const builds = $derived(platform === undefined ? [] : buildsFor(release, platform));
</script>

<section
	aria-labelledby="suggested-title"
	class="min-h-48 rounded-xl border border-border bg-surface/70 p-5 inset-shadow-highlight backdrop-blur-xl reduced-transparency:bg-surface reduced-transparency:backdrop-blur-none"
	{@attach visitor.detect}
>
	<h2 id="suggested-title" class="text-lg font-semibold">{m.download_suggested_heading()}</h2>
	{#if platform !== undefined && builds.length > 0}
		<p class="mt-1 flex items-center gap-2 text-md text-fg-2">
			<PlatformIcon {platform} class="size-4.5" />
			{platformName(platform)}
		</p>
		<div class="mt-4">
			<BuildLinks {repository} release={release.release} {builds} emphasized />
		</div>
	{:else}
		<p class="mt-2 text-md text-fg-2">{m.download_suggested_none()}</p>
	{/if}
</section>
