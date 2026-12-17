<!--
@component
The root layout: loads the app's stylesheet, starts horizon-design's theme controller (which
follows the OS until a mode is chosen, and keeps `data-theme` on `<html>` in step) and the
density (see `density`), connects the shell the app runs in (Android's Back button and invite
links, the desktop app's invite links; each does nothing outside its shell), starts the update
checks (an Android update installs only while no room is open, and no video either but a paused
one in the background), provides the settings, the library, the downloads (and the live region
announcing them, and dropping a finished one whose file was deleted while the app was away, as
it comes back to the front), the backups, whether storage came back after the app went on without it, the updates, the
visual effects, the input, the screen border, the title preview, the player and watch together to
every page, saves the player's watch progress into the library (also as the page is hidden), runs
automatic backups (one that is due runs as the page is hidden, or as the desktop app closes),
offers to restore an earlier install's backup when there is one, and wraps every page in the app's
frame, with the player above the page, the watch-together bar and the room's notices; in a room,
Back from the player asks first. Around each navigation it records whether it is the user's
choice of a player's page (`watch-choice.ts`; history is told as the browser traverses it, and
SvelteKit's navigation going idle without ending, as a fragment's history entry makes it),
closes the preview, keeps focus where SvelteKit puts it, gives focus back near where it was on
going back to a page, and opens the player's page's movie or episode, or closes the player on
leaving it (unless it plays in picture-in-picture). Back closes the preview, or the
screen-border setup, before anything else; the menu action opens the focused card's preview at
once.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import { tick, untrack, type Snippet } from 'svelte';
	import * as v from 'valibot';
	import { PUBLIC_BACKEND_ORIGIN, PUBLIC_WEBSITE_ORIGIN } from '$app/env/public';
	import { afterNavigate, beforeNavigate, snapshot } from '$app/navigation';
	import { navigating, page } from '$app/state';
	import { setVisualEffects, VisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import { InputController, setInput } from '#lib/input/input-controller.ts';
	import { systemClock } from '#lib/clock.ts';
	import DownloadAnnouncer from '#lib/downloads/DownloadAnnouncer.svelte';
	import { setDownloads } from '#lib/downloads/downloads-state.svelte.ts';
	import { setBackups } from '#lib/library/backup/backups.svelte.ts';
	import { setLibrary } from '#lib/library/library-state.svelte.ts';
	import { ProgressRecorder } from '#lib/library/progress-recorder.ts';
	import { setSettings } from '#lib/library/settings-state.svelte.ts';
	import { setStorageRecovery } from '#lib/library/storage-recovery.svelte.ts';
	import { attachAndroidShell } from '#lib/platform/android-shell.ts';
	import { androidShellPlugin } from '#lib/platform/android-plugin.ts';
	import { attachDesktopShell } from '#lib/platform/desktop-shell.ts';
	import { loadWatchItem } from '#lib/player/load-watch-item.ts';
	import { NowPlaying, setNowPlaying } from '#lib/player/now-playing.svelte.ts';
	import PlayerHost from '#lib/player/PlayerHost.svelte';
	import { setWatchChoices } from '#lib/player/watch-choice.ts';
	import { PlayerState, setPlayer } from '#lib/player/player-state.svelte.ts';
	import RoomBackGuard from '#lib/together/RoomBackGuard.svelte';
	import RoomBanner from '#lib/together/RoomBanner.svelte';
	import RoomNotices from '#lib/together/RoomNotices.svelte';
	import { setTogether, Together } from '#lib/together/together.svelte.ts';
	import AppFrame from '#lib/shell/AppFrame.svelte';
	import { startDestinationPrefetch } from '#lib/shell/destination-prefetch.ts';
	import SearchField from '#lib/search/SearchField.svelte';
	import { attachColourTheme } from '#lib/colour-themes/colour-theme-attachment.ts';
	import { attachDensity } from '#lib/shell/density.ts';
	import { ScreenBorder, setScreenBorder } from '#lib/shell/screen-border.svelte.ts';
	import TitlePreviewLayer from '#lib/title/TitlePreviewLayer.svelte';
	import { setTitlePreview, TitlePreview } from '#lib/title/title-preview.svelte.ts';
	import { mayInstallUpdate } from '#lib/updates/install-gate.ts';
	import { setUpdates } from '#lib/updates/update-state.svelte.ts';
	import type { LayoutData } from './$types';
	import '#lib/shell/app.css';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();

	// The root layout's data never changes (see `+layout.ts`): its services are set up once.
	// svelte-ignore state_referenced_locally
	const { services } = data;
	const visualEffects = new VisualEffects(services.settings);
	const preview = new TitlePreview(services.catalog);
	const input = new InputController();
	const screenBorder = new ScreenBorder(services.settings, input);
	setSettings(services.settings);
	setLibrary(services.library);
	setDownloads(services.downloads);
	setBackups(services.backups);
	setStorageRecovery(services.storageRecovery);
	setUpdates(services.updates);
	setVisualEffects(visualEffects);
	setTitlePreview(preview);
	setInput(input);
	setScreenBorder(screenBorder);

	/** Where focus was in a history entry: read back from session storage, so validated. */
	const focusPlaceSchema = v.object({
		left: v.pipe(v.number(), v.finite()),
		top: v.pipe(v.number(), v.finite()),
		right: v.pipe(v.number(), v.finite()),
		bottom: v.pipe(v.number(), v.finite())
	});

	snapshot<unknown>({
		id: 'focus',
		capture: () => input.focusPlace(),
		restore: (value) => {
			const place = v.safeParse(focusPlaceSchema, value);
			if (!place.success) return;
			// After the page's lists and scroll position are back (see `list-place`).
			void tick().then(() => {
				requestAnimationFrame(() => {
					input.restoreFocus(place.output);
				});
			});
		}
	});
	/**
	 * The first start's welcome screen, until the user starts: only while the settings are saved,
	 * or it would come back at every start.
	 */
	const welcomeOpen = $derived(
		services.settings.storage.kind === 'saving' && !services.settings.welcomed
	);

	/**
	 * Ends the welcome screen, if it shows and the screen-border setup isn't open over it (Back
	 * closes the setup first); whether it did.
	 */
	function closeWelcome(): boolean {
		if (!welcomeOpen || screenBorder.setupOpen) return false;
		services.settings.welcome();
		return true;
	}

	/** The pages the search field shows above: the browse pages and the search page itself. */
	const searchShown = $derived(
		page.route.id === '/[category=browse-category]' || page.route.id === '/search'
	);

	const player = new PlayerState(undefined, () => ({
		anime: services.settings.player.animeAudio,
		language: services.settings.player.audioLanguage
	}));
	const nowPlaying = new NowPlaying(
		player,
		(media, signal) =>
			loadWatchItem(services.catalog, media, { fetch, signal }, services.roomAudience.of(media)),
		(media) => services.library.savedPosition(media),
		services.watchChoices,
		() => services.catalog.rules()
	);
	const recorder = new ProgressRecorder(player, services.library, systemClock);
	// The document's fullscreen is offered where the platform has one: the Android WebView's
	// refuses (there, the screen held sideways on the player's page is the phone's fullscreen).
	const markFullscreenSupport = (): (() => void) => {
		void androidShellPlugin().then((plugin) => {
			nowPlaying.fullscreenAvailable = plugin === undefined && document.fullscreenEnabled;
		});
		return () => undefined;
	};
	const together = new Together({
		settings: services.settings,
		player,
		nowPlaying,
		backendOrigin: PUBLIC_BACKEND_ORIGIN,
		websiteOrigin: PUBLIC_WEBSITE_ORIGIN
	});
	services.roomAudience.follow({
		media: () => together.room?.media,
		replacement: (media) => together.room?.playback.replacement(media)
	});
	setPlayer(player);
	setNowPlaying(nowPlaying);
	setWatchChoices(services.watchChoices);
	setTogether(together);
	startDestinationPrefetch();

	/** Whether installing an Android update now interrupts nothing (`install-gate.ts`). */
	function updateMayInstall(): boolean {
		return mayInstallUpdate({
			player,
			roomOpen: together.roomOpen,
			hidden: document.visibilityState === 'hidden'
		});
	}

	beforeNavigate((navigation) => {
		services.watchChoices.navigationStarts(
			navigation.type,
			navigation.to?.url,
			navigation.complete
		);
		services.navigation.begin();
		preview.close();
		input.navigationStarts();
	});

	afterNavigate((navigation) => {
		input.navigationEnded();
		services.watchChoices.navigationEnded(navigation.type, navigation.to?.url);
		nowPlaying.navigated(page.data.watch);
	});

	// SvelteKit tells of no navigation ending without `afterNavigate` (one a fragment's history
	// entry aborted): its `navigating` state going back to none is the only sign. The effect sets
	// no state itself (`navigationIdle` keeps plain fields), and `untrack` keeps what the call reads
	// out of its dependencies. The navigation it may start (the player's own page change, through
	// `follow`) only reruns it: it returns while that one is under way, and `navigationIdle` does
	// nothing once it ends (no history traversed meanwhile).
	$effect(() => {
		if (navigating.type !== null) return;
		untrack(() => {
			services.watchChoices.navigationIdle();
		});
	});
</script>

<svelte:document
	onvisibilitychange={() => {
		if (document.visibilityState !== 'hidden') {
			void services.downloads.checkFinished();
			return;
		}
		recorder.save();
		services.backups.pageHidden();
	}}
/>

<div
	class="contents"
	{@attach () => theme.initialize()}
	{@attach attachColourTheme(services.settings)}
	{@attach recorder.attach}
	{@attach attachDensity}
	{@attach visualEffects.attach}
	{@attach input.attach}
	{@attach services.watchChoices.attach}
	{@attach screenBorder.attach}
	{@attach () => input.handle('back', screenBorder.closeSetup)}
	{@attach () => input.handle('back', closeWelcome)}
	{@attach () => input.handle('back', preview.dismiss)}
	{@attach attachAndroidShell(input)}
	{@attach markFullscreenSupport}
	{@attach services.backups.attach}
	{@attach attachDesktopShell(() => services.backups.appClosing())}
	{@attach services.updates.attach(updateMayInstall)}
>
	<div class="contents" inert={screenBorder.setupOpen || welcomeOpen}>
		<AppFrame immersive={nowPlaying.immersive}>
			<RoomBanner />
			<PlayerHost />
			<div class={nowPlaying.immersive ? 'hidden' : 'contents'}>
				{#if searchShown}
					<SearchField
						understanding={services.searchUnderstanding}
						class="max-w-xl px-4 pt-8 sm:px-8"
					/>
				{/if}
				{@render children()}
			</div>
		</AppFrame>
		<TitlePreviewLayer />
		<DownloadAnnouncer />
		{#if services.backups.offered}
			{#await import('#lib/library/backup/RestoreOfferDialog.svelte') then { default: RestoreOfferDialog }}
				<RestoreOfferDialog />
			{/await}
		{/if}
		<RoomNotices />
		<RoomBackGuard />
	</div>
	{#if welcomeOpen}
		<div class="contents" inert={screenBorder.setupOpen}>
			{#await import('#lib/shell/WelcomeScreen.svelte') then { default: WelcomeScreen }}
				<WelcomeScreen onstart={closeWelcome} />
			{/await}
		</div>
	{/if}
	{#if screenBorder.setupOpen}
		{#await import('#lib/shell/ScreenBorderSetup.svelte') then { default: ScreenBorderSetup }}
			<ScreenBorderSetup />
		{/await}
	{/if}
</div>
