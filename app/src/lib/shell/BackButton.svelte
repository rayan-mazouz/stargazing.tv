<!--
@component
The header's Back button, on a title's or a person's page and on the search page: back in history,
which shows the page left as it was (its URL with its search, filters and sort, its loaded lists
and its scroll position), or home when the app opened on this page.
-->
<script lang="ts">
	import { IconButton } from 'horizon-design';
	import BackIcon from '~icons/mingcute/arrow-left-line';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';

	function goBack(): void {
		if (navigation.canGoBack) {
			history.back();
			return;
		}
		void goto(resolve('/'));
	}
</script>

<IconButton label={m.action_back()} variant="ghost" size="lg" onclick={goBack}>
	<BackIcon />
</IconButton>
