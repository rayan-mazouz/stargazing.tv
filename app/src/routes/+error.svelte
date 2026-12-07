<!--
@component
The error page of every route: shows the shell's error page for the failed route's status and
catalog failure. Retrying loads the same address again.
-->
<script lang="ts">
	import { goto } from '$app/navigation';
	import { page } from '$app/state';
	import ErrorPage from '#lib/shell/ErrorPage.svelte';
</script>

<ErrorPage
	status={page.status}
	catalogError={page.error?.catalogError}
	onretry={() => {
		// The current address, which SvelteKit already resolved: loading it again retries the page.
		// eslint-disable-next-line svelte/no-navigation-without-resolve -- see above
		void goto(page.url.href, { replace: true, reset: false });
	}}
/>
