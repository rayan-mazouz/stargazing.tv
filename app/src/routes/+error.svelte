<!--
@component
The error page of every route: shows the shell's error page for the failed route's status.
-->
<script lang="ts">
	import { page } from '$app/state';
	import ErrorPage from '#lib/shell/ErrorPage.svelte';
</script>

<ErrorPage status={page.status} />
