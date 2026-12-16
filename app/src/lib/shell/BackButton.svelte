<!--
@component
The header's Back button, on a title's or a person's page and on the search page: back to the
latest page of the history that is neither this one nor a player's page (see `history-back`),
shown as it was left (its URL with its search, filters and sort, its loaded lists and its scroll
position), or home when there is none.
-->
<script lang="ts">
	import { IconButton } from 'horizon-design';
	import BackIcon from '~icons/mingcute/arrow-left-line';
	import { goto } from '$app/navigation';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';
	import { goBackInHistory } from './history-back.ts';

	function goBack(): void {
		if (!goBackInHistory()) void goto(resolve('/'), { replace: true });
	}
</script>

<IconButton label={m.action_back()} variant="ghost" size="lg" onclick={goBack}>
	<BackIcon />
</IconButton>
