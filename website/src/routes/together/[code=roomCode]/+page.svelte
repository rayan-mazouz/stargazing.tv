<!--
@component
The invite page, at `/together/{code}` (and `/fr/together/{code}`). The route's matcher has
already read the code into its canonical form. Never listed by search engines: the code is the
room's.
-->
<script lang="ts">
	import { latestRelease } from 'virtual:latest-release';
	import { PUBLIC_RELEASES_REPOSITORY } from '$app/env/public';
	import PageHead from '#lib/frame/PageHead.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import InvitePage from '#lib/invite/InvitePage.svelte';
	import type { PageProps } from './$types';

	let { params }: PageProps = $props();
</script>

<PageHead title={m.invite_title()} indexed={false} />
<InvitePage code={params.code} repository={PUBLIC_RELEASES_REPOSITORY} release={latestRelease} />
