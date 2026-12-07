<!--
@component
The landing page, at `/` (and `/fr`).
-->
<script lang="ts">
	import PageHead from '#lib/frame/PageHead.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import LandingPage from '#lib/landing/LandingPage.svelte';
</script>

<PageHead title={undefined} description={m.landing_description()} indexed={true} />
<LandingPage />
