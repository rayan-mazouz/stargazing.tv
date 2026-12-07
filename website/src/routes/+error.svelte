<!--
@component
The error page of every route rendered in the browser: an unknown address reached by a link, or
an invite link whose room code isn't one.
-->
<script lang="ts">
	import { page } from '$app/state';
	import { errorTitle } from '#lib/frame/error-title.ts';
	import ErrorMessage from '#lib/frame/ErrorMessage.svelte';
	import PageHead from '#lib/frame/PageHead.svelte';
</script>

<PageHead title={errorTitle(page.status)} indexed={false} />
<ErrorMessage status={page.status} />
