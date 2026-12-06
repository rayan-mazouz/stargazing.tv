<!--
@component
The root layout: loads the app's stylesheet, starts horizon-design's theme controller (which
follows the OS until a mode is chosen, and keeps `data-theme` on `<html>` in step), and wraps every
page in the app's frame.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import AppFrame from '#lib/shell/AppFrame.svelte';
	import '#lib/shell/app.css';

	let { children }: { children: Snippet } = $props();
</script>

<div class="contents" {@attach () => theme.initialize()}>
	<AppFrame>
		{@render children()}
	</AppFrame>
</div>
