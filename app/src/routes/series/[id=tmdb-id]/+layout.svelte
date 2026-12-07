<!--
@component
A series' page: the title page, with the chosen season's episodes (the child page) in it. Choosing
another season changes only the child page.
-->
<script lang="ts">
	import type { Snippet } from 'svelte';
	import TitlePage from '#lib/title/TitlePage.svelte';
	import type { LayoutData } from './$types';

	let { data, children }: { data: LayoutData; children: Snippet } = $props();
</script>

<TitlePage details={data.series} catalog={data.services.catalog}>
	{@render children()}
</TitlePage>
