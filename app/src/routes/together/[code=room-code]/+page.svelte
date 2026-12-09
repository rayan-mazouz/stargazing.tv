<!--
@component
An invite link's page (`/together/{code}`, opened by the shells' invite links): the room's code,
and Join.
-->
<script lang="ts">
	import TogetherPage from '#lib/together/TogetherPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<TogetherPage code={data.code} />
