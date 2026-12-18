<!--
@component
What went wrong last with watch together (a room that couldn't be created, or one that ended for
this participant), in a live region, with the action that dismisses it. The live region is
always there, empty without a problem, so screen readers announce one as it appears. The player
plays on, on its own.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { systemClock } from '#lib/clock.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { problemMessage } from './problem-message.ts';
	import { getTogether } from './together.svelte.ts';

	const together = getTogether();
</script>

<div role="status">
	{#if together.problem !== undefined}
		{#await import('#lib/shell/NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="warning"
				title={m.together_heading()}
				description={problemMessage(together.problem, systemClock.now())}
			>
				<Button
					variant="tint"
					size="md"
					onclick={() => {
						together.dismissProblem();
					}}
				>
					{m.action_dismiss()}
				</Button>
			</NoticeAlert>
		{/await}
	{/if}
</div>
