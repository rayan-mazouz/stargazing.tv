<!--
@component
A person's page.
-->
<script lang="ts">
	import PersonPage from '#lib/person/PersonPage.svelte';
	import type { PageData } from './$types';

	let { data }: { data: PageData } = $props();
</script>

<PersonPage person={data.person} />
