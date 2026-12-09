<!--
@component
One platform on the download page: its name and logo, what it needs, its builds' download links
(once an invite code has unlocked a release), and how to install. Its `id` is the platform, so a
link can lead to it.
-->
<script lang="ts">
	import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { AppPath } from '@stargazing/releases/app-path';
	import type { Platform, ReleaseManifest } from '@stargazing/releases/release-manifest';
	import BuildLinks from './BuildLinks.svelte';
	import InstallSteps from './InstallSteps.svelte';
	import PlatformIcon from './PlatformIcon.svelte';
	import { buildsFor, platformName, platformRequirements } from './release-builds.ts';

	let {
		origin,
		platform,
		unlocked
	}: {
		/** The origin of the bucket that holds the builds. */
		origin: DownloadOrigin;
		platform: Platform;
		/** The release an invite code unlocked, and its app path; `undefined` until then. */
		unlocked: { readonly appPath: AppPath; readonly release: ReleaseManifest } | undefined;
	} = $props();

	const builds = $derived(unlocked === undefined ? [] : buildsFor(unlocked.release, platform));
	const headingId = $derived(`platform-${platform}`);
</script>

<section
	id={platform}
	aria-labelledby={headingId}
	class="scroll-mt-24 rounded-xl border border-border bg-surface p-6 inset-shadow-highlight"
>
	<div class="flex items-center gap-3">
		<span class="grid size-11 shrink-0 place-items-center rounded-lg bg-hover text-fg">
			<PlatformIcon {platform} class="size-6" />
		</span>
		<div>
			<h3 id={headingId} class="text-2xl font-bold">{platformName(platform)}</h3>
			<p class="text-md text-muted">{platformRequirements(platform)}</p>
		</div>
	</div>
	{#if unlocked !== undefined && builds.length > 0}
		<div class="mt-5">
			<BuildLinks {origin} appPath={unlocked.appPath} release={unlocked.release.release} {builds} />
		</div>
	{/if}
	<h4 class="mt-6 text-lg font-semibold">{m.download_install_heading()}</h4>
	<div class="mt-2">
		<InstallSteps {platform} />
	</div>
</section>
