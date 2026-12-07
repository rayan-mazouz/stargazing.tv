<!--
@component
The root layout: loads the app's stylesheet, starts horizon-design's theme controller (which
follows the OS until a mode is chosen, and keeps `data-theme` on `<html>` in step), connects the
shell the app runs in (Android's Back button and invite links, the desktop app's invite links;
each does nothing outside its shell), provides the settings, the visual effects and the title
preview to every page, starts a new navigation signal before each navigation, and wraps every
page in the app's frame.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { beforeNavigate } from '$app/navigation';
	import { setVisualEffects, VisualEffects } from '#lib/effects/visual-effects.svelte.ts';
	import { setSettings } from '#lib/library/settings-state.svelte.ts';
	import { attachAndroidShell } from '#lib/platform/android-shell.ts';
	import { attachDesktopShell } from '#lib/platform/desktop-shell.ts';
	import AppFrame from '#lib/shell/AppFrame.svelte';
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
	setSettings(services.settings);
	setVisualEffects(visualEffects);
	setTitlePreview(preview);

	beforeNavigate(() => {
		services.navigation.begin();
		preview.close();
	});
</script>

<div
	class="contents"
	{@attach () => theme.initialize()}
	{@attach visualEffects.attach}
	{@attach attachAndroidShell}
	{@attach attachDesktopShell}
>
	<AppFrame>
		{@render children()}
	</AppFrame>
	<TitlePreviewLayer />
</div>
