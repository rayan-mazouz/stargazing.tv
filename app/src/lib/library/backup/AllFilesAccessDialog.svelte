<!--
@component
The screen that explains "All files access" before the system's settings screen asks for it
(AGENTS.md, Backups): on Android devices without a folder picker, a reinstalled app finds its
earlier backups in Documents/stargazing.tv only with it, and it is used for that folder only.
Continue opens the system's screen (`onContinue`); either answer is remembered, so the app asks once
by itself; the Backups section offers it again.
-->
<script lang="ts">
	import { Button, Dialog } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';

	let { open = $bindable(false), onContinue }: { open?: boolean; onContinue: () => void } =
		$props();
</script>

<Dialog
	title={m.backups_all_files_access_title()}
	description={m.backups_all_files_access_description()}
	closeLabel={m.action_close()}
	bind:open
>
	<p class="text-md">{m.backups_all_files_access_steps()}</p>
	{#snippet footer()}
		<Button
			variant="tint"
			size="lg"
			onclick={() => {
				open = false;
			}}
		>
			{m.action_not_now()}
		</Button>
		<Button
			variant="primary"
			size="lg"
			autofocus
			onclick={() => {
				open = false;
				onContinue();
			}}
		>
			{m.action_continue()}
		</Button>
	{/snippet}
</Dialog>
