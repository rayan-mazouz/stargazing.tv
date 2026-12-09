<!--
@component
The builds for the visitor's device, first once an invite code has unlocked the downloads: the
platform the address names (a short link, such as `/apk`), or else the visitor's, guessed once the
page is shown (see `#lib/releases/visitor-platform`); its installer is the primary action. When
the platform can't be told or has no build, the visitor is pointed to the full list below, which
always holds every build.
-->
<script lang="ts">
	import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { AppPath } from '@stargazing/releases/app-path';
	import type { Platform, ReleaseManifest } from '@stargazing/releases/release-manifest';
	import { VisitorPlatform } from '#lib/releases/visitor-platform.svelte.ts';
	import BuildLinks from './BuildLinks.svelte';
	import PlatformIcon from './PlatformIcon.svelte';
	import { buildsFor, platformName } from './release-builds.ts';

	let {
		origin,
		appPath,
		release,
		named
	}: {
		origin: DownloadOrigin;
		appPath: AppPath;
		release: ReleaseManifest;
		/** The platform the address names, which comes before the visitor's. */
		named: Platform | undefined;
	} = $props();

	const visitor = new VisitorPlatform();
	const platform = $derived(named ?? visitor.platform);
	const builds = $derived(platform === undefined ? [] : buildsFor(release, platform));
</script>

<section
	aria-labelledby="suggested-title"
	class="rounded-xl border border-border bg-surface/70 p-5 inset-shadow-highlight backdrop-blur-xl reduced-transparency:bg-surface reduced-transparency:backdrop-blur-none"
	{@attach visitor.detect}
>
	<h2 id="suggested-title" class="text-lg font-semibold">{m.download_suggested_heading()}</h2>
	{#if platform !== undefined && builds.length > 0}
		<p class="mt-1 flex items-center gap-2 text-md text-fg-2">
			<PlatformIcon {platform} class="size-4.5" />
			{platformName(platform)}
		</p>
		<div class="mt-4">
			<BuildLinks {origin} {appPath} release={release.release} {builds} emphasized />
		</div>
	{:else}
		<p class="mt-2 text-md text-fg-2">{m.download_suggested_none()}</p>
	{/if}
</section>
