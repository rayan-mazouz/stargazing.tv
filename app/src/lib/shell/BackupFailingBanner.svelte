<!--
@component
The banner that says automatic backups are failing (AGENTS.md, Backups): once several failed in a
row, why the last one failed, and the way to the Backups settings, where the fix is (pick the
folder again, allow access, or see the storage is full). Failures never interrupt the user
otherwise. It sits under the header, in a live region, so it is announced when it appears, and it
goes once a backup succeeds or automatic backups are turned off.
-->
<script lang="ts">
	import { buttonVariants } from 'horizon-design';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';
	import { problemMessage } from '#lib/library/backup/backup-messages.ts';
	import { getBackups } from '#lib/library/backup/backups.svelte.ts';

	const backups = getBackups();
	const settingsHref = `${resolve('/settings')}#backups`;
	const linkClass = buttonVariants({ variant: 'tint', size: 'md', className: 'mt-2' });
</script>

<div role="status" class="contents">
	{#if backups.failing !== undefined}
		{#await import('./NoticeAlert.svelte') then { default: NoticeAlert }}
			<NoticeAlert
				variant="warning"
				title={m.backups_failing_title()}
				description={m.backups_failing({
					count: String(backups.backupSettings.current.failuresInARow),
					reason: problemMessage(backups.failing)
				})}
				class="mx-4 mt-3 sm:mx-8"
			>
				<!-- eslint-disable-next-line svelte/no-navigation-without-resolve -- the resolved path, with the section's fragment -->
				<a href={settingsHref} class={linkClass}>{m.backups_failing_open()}</a>
			</NoticeAlert>
		{/await}
	{/if}
</div>
