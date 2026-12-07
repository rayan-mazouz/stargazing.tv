<!--
@component
The root layout: loads the website's stylesheet and wraps every page in the website's frame.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import SiteFrame from '#lib/frame/SiteFrame.svelte';
	import '#lib/frame/website.css';

	let { children }: { children: Snippet } = $props();
</script>

<SiteFrame>
	{@render children()}
</SiteFrame>
