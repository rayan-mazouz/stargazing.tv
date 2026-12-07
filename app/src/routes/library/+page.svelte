<!--
@component
The Library page.
-->
<script lang="ts">
	import LibraryPage from '#lib/library/LibraryPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<LibraryPage catalog={data.services.catalog} />
