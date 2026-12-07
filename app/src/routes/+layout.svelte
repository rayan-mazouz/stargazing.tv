<!--
@component
The root layout: loads the app's stylesheet, starts horizon-design's theme controller (which
follows the OS until a mode is chosen, and keeps `data-theme` on `<html>` in step) and the
density (see `density`), connects the shell the app runs in (Android's Back button and invite
links, the desktop app's invite links; each does nothing outside its shell), provides the settings, the visual effects, the input, the
screen border and the title preview to every page, and wraps every page in the app's frame.
Around each navigation it closes the preview, keeps focus where SvelteKit puts it, and gives
focus back near where it was on going back to a page. Back closes the preview, or the
screen-border setup, before anything else; the menu action opens the focused card's preview at
once.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import { tick, type Snippet } from 'svelte';
	import * as v from 'valibot';
	import { afterNavigate, beforeNavigate, snapshot } from '$app/navigation';
	import { setVisualEffects, VisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import { InputController, setInput } from '#lib/input/input-controller.ts';
	import { setSettings } from '#lib/library/settings-state.svelte.ts';
	import { attachAndroidShell } from '#lib/platform/android-shell.ts';
	import { attachDesktopShell } from '#lib/platform/desktop-shell.ts';
	import AppFrame from '#lib/shell/AppFrame.svelte';
	import { attachDensity } from '#lib/shell/density.ts';
	import { ScreenBorder, setScreenBorder } from '#lib/shell/screen-border.svelte.ts';
	import ScreenBorderSetup from '#lib/shell/ScreenBorderSetup.svelte';
	import TitlePreviewLayer from '#lib/title/TitlePreviewLayer.svelte';
	import { setTitlePreview, TitlePreview } from '#lib/title/title-preview.svelte.ts';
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

	beforeNavigate(() => {
		services.navigation.begin();
		preview.close();
		input.navigationStarts();
	});

	afterNavigate(() => {
		input.navigationEnded();
	});
</script>

<div
	class="contents"
	{@attach () => theme.initialize()}
	{@attach attachDensity}
	{@attach visualEffects.attach}
	{@attach input.attach}
	{@attach screenBorder.attach}
	{@attach () => input.handle('back', screenBorder.closeSetup)}
	{@attach () => input.handle('back', preview.dismiss)}
	{@attach () => input.handle('menu', preview.openFocused)}
	{@attach attachAndroidShell(input)}
	{@attach attachDesktopShell}
>
	<div class="contents" inert={screenBorder.setupOpen}>
		<AppFrame>
			{@render children()}
		</AppFrame>
		<TitlePreviewLayer />
	</div>
	{#if screenBorder.setupOpen}
		<ScreenBorderSetup />
	{/if}
</div>
