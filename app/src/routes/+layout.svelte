<!--
@component
The root layout: loads the app's stylesheet, starts horizon-design's theme controller (which
follows the OS until a mode is chosen, and keeps `data-theme` on `<html>` in step), connects the
shell the app runs in (Android's Back button and invite links, the desktop app's invite links;
each does nothing outside its shell), and wraps every page in the app's frame.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { attachAndroidShell } from '#lib/platform/android-shell.ts';
	import { attachDesktopShell } from '#lib/platform/desktop-shell.ts';
	import AppFrame from '#lib/shell/AppFrame.svelte';
	import '#lib/shell/app.css';

	let { children }: { children: Snippet } = $props();
</script>

<div
	class="contents"
	{@attach () => theme.initialize()}
	{@attach attachAndroidShell}
	{@attach attachDesktopShell}
>
	<AppFrame>
		{@render children()}
	</AppFrame>
</div>
