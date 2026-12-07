<!--
@component
The page an invite link opens (`/together/{code}`), for someone who doesn't have the app or opened
the link outside it: the room code, in the grouped form people read and type, with a button to
copy it; a button that opens the desktop app on the room (`stargazing://together/{code}`, the link
the app registers); and the downloads, those for the visitor's device first. Rendered in the
browser only, from the room code in the address, and never listed by search engines: the code
is the room's.
-->
<script lang="ts">
	import { buttonVariants, Clipboard } from 'horizon-design';
	import { formatRoomCode, type RoomCode } from '@stargazing/room-protocol';
	import ExternalIcon from '~icons/mingcute/external-link-line';
	import GroupIcon from '~icons/mingcute/group-3-line';
	import BuildLinks from '#lib/download/BuildLinks.svelte';
	import PlatformIcon from '#lib/download/PlatformIcon.svelte';
	import { buildsFor, platformName } from '#lib/download/release-builds.ts';
	import type { ReleasesRepository } from '#lib/configuration/website-configuration.ts';
	import { localizedPath } from '#lib/frame/links.ts';
	import NightSky from '#lib/frame/NightSky.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { ReleaseManifest } from '#lib/releases/release-manifest.ts';
	import { VisitorPlatform } from '#lib/releases/visitor-platform.svelte.ts';

	let {
		code,
		repository,
		release
	}: {
		/** The room's code, in its canonical form. */
		code: RoomCode;
		/** The repository whose releases hold the builds. */
		repository: ReleasesRepository;
		/** The latest release, or `undefined` before the first. */
		release: ReleaseManifest | undefined;
	} = $props();

	const displayedCode = $derived(formatRoomCode(code));
	const appLink = $derived(`stargazing://together/${code}`);
	const visitor = new VisitorPlatform();
	const platform = $derived(visitor.platform);
	const builds = $derived(
		release === undefined || platform === undefined ? [] : buildsFor(release, platform)
	);
</script>

<div class="relative isolate overflow-hidden">
	<NightSky />
	<section
		aria-labelledby="invite-title"
		class="mx-auto flex max-w-3xl flex-col items-start gap-6 px-4 pt-16 pb-12 sm:px-6 sm:pt-24"
	>
		<span class="grid size-14 place-items-center rounded-xl bg-primary-subtle text-primary">
			<GroupIcon class="size-7" aria-hidden="true" />
		</span>
		<h1 id="invite-title" class="text-4xl font-bold text-balance sm:text-display-sm">
			{m.invite_heading()}
		</h1>
		<p class="text-xl text-pretty text-fg-2">{m.invite_intro()}</p>
		<div
			class="flex w-full flex-col gap-4 rounded-xl border border-border bg-surface/70 p-6 inset-shadow-highlight backdrop-blur-xl reduced-transparency:bg-surface reduced-transparency:backdrop-blur-none"
		>
			<div>
				<h2 class="text-md font-semibold text-muted">{m.invite_code_label()}</h2>
				<p class="mt-1 font-mono text-3xl font-bold tracking-widest break-all sm:text-4xl">
					{displayedCode}
				</p>
			</div>
			<Clipboard
				value={displayedCode}
				label={m.invite_code_label()}
				hideLabel={true}
				translations={{
					triggerLabel: (copied: boolean) =>
						copied ? m.invite_code_copied() : m.invite_copy_code()
				}}
				class="max-w-sm"
			/>
			<div class="flex flex-col items-start gap-2">
				<a
					href={appLink}
					class={buttonVariants({ variant: 'primary', size: 'lg', className: 'min-h-12' })}
				>
					<ExternalIcon aria-hidden="true" />
					{m.invite_open()}
				</a>
				<p class="text-md text-fg-2">{m.invite_open_hint()}</p>
				<p class="text-md text-fg-2">{m.invite_android_hint()}</p>
			</div>
		</div>
	</section>
</div>

<section
	aria-labelledby="no-app-title"
	class="mx-auto flex max-w-3xl flex-col items-start gap-4 px-4 pb-24 sm:px-6"
	{@attach visitor.detect}
>
	<h2 id="no-app-title" class="text-2xl font-bold">{m.invite_no_app_heading()}</h2>
	<p class="text-lg text-fg-2">{m.invite_get_app()}</p>
	{#if release === undefined}
		<p class="text-md text-fg-2">{m.download_coming_text()}</p>
	{:else if platform !== undefined && builds.length > 0}
		<div class="flex w-full flex-col gap-3">
			<h3 class="flex items-center gap-2 text-lg font-semibold">
				<PlatformIcon {platform} class="size-5" />
				{m.invite_get_for_platform({ platform: platformName(platform) })}
			</h3>
			<BuildLinks {repository} release={release.release} {builds} emphasized />
		</div>
	{/if}
	<a
		href={localizedPath('/download')}
		class={buttonVariants({ variant: 'default', size: 'lg', className: 'min-h-12' })}
	>
		{m.invite_all_downloads()}
	</a>
</section>
