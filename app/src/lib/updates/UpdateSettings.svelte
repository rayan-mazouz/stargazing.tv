<!--
@component
The updates section of the settings: the app's version, "Install updates automatically", "Check
for updates", where the update stands (announced as it changes), and the action it calls for.
Outside the desktop and Android apps, or in a development build, only the version and why it
doesn't update itself.
-->
<script lang="ts">
	import { Button, Switch } from 'horizon-design';
	import { version } from '$app/env';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import UpdateActions from './UpdateActions.svelte';
	import { updateMessage } from './update-message.ts';
	import { getUpdates } from './update-state.svelte.ts';

	const settings = getSettings();
	const updates = getUpdates();

	const message = $derived(updateMessage(updates.status));
	const supported = $derived(updates.status.kind !== 'unsupported');
	const busy = $derived(
		updates.status.kind === 'checking' ||
			updates.status.kind === 'downloading' ||
			updates.status.kind === 'waiting' ||
			updates.status.kind === 'installing' ||
			updates.status.kind === 'confirming'
	);
</script>

<section class="flex flex-col gap-4" aria-labelledby="updates-heading">
	<h2 id="updates-heading" class="text-xl font-semibold">{m.settings_updates()}</h2>
	<div class="flex flex-col gap-1 rounded-xl border border-border bg-surface">
		<dl class="flex flex-wrap items-center justify-between gap-4 p-4 text-md">
			<dt class="font-medium">{m.settings_version()}</dt>
			<dd class="text-fg-2 tabular-nums select-text">{version}</dd>
		</dl>
		{#if supported}
			<Switch
				size="lg"
				class="flex-row-reverse justify-between gap-6 p-4"
				bind:checked={
					() => settings.installUpdatesAutomatically,
					(value) => {
						settings.update({ installUpdatesAutomatically: value });
					}
				}
			>
				<span class="flex flex-col gap-1">
					<span class="text-md font-medium">{m.settings_install_updates_automatically()}</span>
					<span class="text-sm text-muted">{m.settings_install_updates_automatically_hint()}</span>
				</span>
			</Switch>
		{/if}
		<div class="flex flex-col gap-3 p-4">
			<p class="text-sm text-fg-2" role="status">{message ?? ''}</p>
			{#if supported}
				<div class="flex flex-wrap gap-2">
					<Button
						variant="tint"
						size="lg"
						disabled={busy}
						onclick={() => {
							void updates.checkNow();
						}}
					>
						{m.settings_check_for_updates()}
					</Button>
					<UpdateActions />
				</div>
			{/if}
		</div>
	</div>
</section>
