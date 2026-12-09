<!--
@component
The download page. The builds are unlisted: the page asks for an invite code first, and once the
code works (see `download-access.svelte.ts`), shows the latest release's builds, those for the
visitor's device first, a link that carries the code, and every platform with its builds.
Every platform's requirements and install steps, and how the app updates itself, are shown from
the start. A code that works
before the first release says the first release is coming. The builds come from the download
bucket (`PUBLIC_DOWNLOAD_ORIGIN`).
-->
<script lang="ts">
	import { Alert } from 'horizon-design';
	import { PUBLIC_DOWNLOAD_ORIGIN } from '$app/env/public';
	import NightSky from '#lib/frame/NightSky.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { DownloadAccess } from './download-access.svelte.ts';
	import InviteCodeForm from './InviteCodeForm.svelte';
	import PlatformSection from './PlatformSection.svelte';
	import { PLATFORMS } from './release-builds.ts';
	import ShareLink from './ShareLink.svelte';
	import SuggestedDownloads from './SuggestedDownloads.svelte';

	/** The origin of the bucket that holds the builds. */
	const origin = PUBLIC_DOWNLOAD_ORIGIN;
	const access = new DownloadAccess(origin);
	const state = $derived(access.state);
	const unlocked = $derived(state.status === 'unlocked' ? state : undefined);
</script>

<div class="relative isolate overflow-hidden">
	<NightSky />
	<div class="mx-auto flex max-w-6xl flex-col gap-6 px-4 pt-16 pb-12 sm:px-6 sm:pt-24">
		<h1 class="text-4xl font-bold text-balance sm:text-display-sm">{m.download_heading()}</h1>
		<p class="max-w-2xl text-xl text-pretty text-fg-2">{m.download_intro()}</p>
		<div class="flex max-w-3xl flex-col gap-6">
			<InviteCodeForm {access} />
			{#if state.status === 'unlocked'}
				<SuggestedDownloads
					{origin}
					appPath={state.appPath}
					release={state.release}
					named={access.platform}
				/>
				<ShareLink code={state.code} />
			{:else if state.status === 'noRelease'}
				<Alert
					variant="info"
					title={m.download_coming_title()}
					description={m.download_coming_text()}
				/>
				<ShareLink code={state.code} />
			{/if}
		</div>
	</div>
</div>

<section aria-labelledby="all-platforms" class="mx-auto max-w-6xl px-4 pb-24 sm:px-6">
	<h2 id="all-platforms" class="text-3xl font-bold">{m.download_all_heading()}</h2>
	<p class="mt-3 max-w-3xl text-md text-pretty text-fg-2">{m.download_updates_note()}</p>
	<ul class="mt-6 grid gap-4 lg:grid-cols-2">
		{#each PLATFORMS as platform (platform)}
			<li class="flex [&>section]:flex-1">
				<PlatformSection {origin} {platform} {unlocked} />
			</li>
		{/each}
	</ul>
</section>
