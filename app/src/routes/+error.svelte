<!--
@component
The error page of every route: shows the shell's error page for the failed route's status and
catalog failure. Retrying loads the same address again, as the user's choice when the navigation
that failed was one (`watch-choice.ts`).
-->
<script lang="ts">
	import { page } from '$app/state';
	import { getWatchChoices } from '#lib/player/watch-choice.ts';
	import ErrorPage from '#lib/shell/ErrorPage.svelte';

	const watchChoices = getWatchChoices();
</script>

<ErrorPage
	status={page.status}
	catalogError={page.error?.catalogError}
	onretry={() => {
		void watchChoices.retry(page.url);
	}}
/>
