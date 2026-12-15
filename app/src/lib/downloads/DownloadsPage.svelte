<!--
@component
The Downloads page (AGENTS.md, Downloads): every download in the order it was added, with its
title (a link to the title's page) and episode, where it stands, a progress bar while unfinished,
and its actions: Pause while it runs or waits, Resume (or Try again, after a failure), Cancel an
unfinished one (after a confirmation: its partial file is deleted), Remove a finished one from the
list (its file stays). Opening the page drops the finished downloads whose file was deleted
outside the app (the app coming back to the front does too, from the root layout). Notices say when the list isn't saved (with a Reload action once storage is
ready after the app went on without it), or some of it couldn't be read.
-->
<script lang="ts">
	import { Alert, AlertDialog, Button, buttonVariants, Progress } from 'horizon-design';
	import CloseIcon from '~icons/mingcute/close-line';
	import DownloadsIcon from '~icons/mingcute/download-2-line';
	import PauseIcon from '~icons/mingcute/pause-line';
	import PlayIcon from '~icons/mingcute/play-line';
	import RefreshIcon from '~icons/mingcute/refresh-2-line';
	import TmdbImage from '#lib/catalog/TmdbImage.svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import EmptyState from '#lib/shell/EmptyState.svelte';
	import { getStorageRecovery } from '#lib/library/storage-recovery.svelte.ts';
	import { titleHref } from '#lib/title/title-links.ts';
	import { canPause, canResume } from './download-queue.ts';
	import { downloadName, statusText } from './download-text.ts';
	import { getDownloads } from './downloads-state.svelte.ts';

	const downloads = getDownloads();
	const recovery = getStorageRecovery();
	const recoverable = $derived(downloads.storage === 'unavailable' && recovery.recoverable);
	// The user may have deleted a finished file in a file manager since the list was last shown.
	void downloads.checkFinished();
</script>

<svelte:head>
	<title>{m.page_title({ page: m.navigation_downloads() })}</title>
</svelte:head>

<div class="flex flex-col gap-6 px-4 py-8 sm:px-8">
	<h1 class="text-3xl font-bold">{m.navigation_downloads()}</h1>
	{#if recoverable}
		<Alert variant="warning" description={m.downloads_storage_recoverable()}>
			<Button
				variant="tint"
				size="lg"
				class="mt-2"
				onclick={() => {
					location.reload();
				}}
			>
				{m.action_reload()}
			</Button>
		</Alert>
	{:else if downloads.storage !== 'saving'}
		<Alert variant="warning" description={m.downloads_storage_notice()} />
	{/if}
	{#if downloads.unreadable > 0}
		<Alert variant="warning" description={m.downloads_unreadable()}>
			<Button
				variant="tint"
				size="lg"
				class="mt-2"
				onclick={() => {
					downloads.clearUnreadable();
				}}
			>
				{m.downloads_clear_unreadable()}
			</Button>
		</Alert>
	{/if}
	{#if !downloads.available}
		<p class="max-w-prose text-lg text-fg-2">{m.downloads_unavailable()}</p>
	{:else if downloads.downloads.length === 0}
		<EmptyState heading={m.downloads_empty()} text={m.downloads_empty_hint()}>
			{#snippet icon()}<DownloadsIcon aria-hidden="true" />{/snippet}
		</EmptyState>
	{:else}
		<ul class="grid gap-4 lg:grid-cols-2">
			{#each downloads.downloads as download (download.id)}
				<li class="flex gap-4 rounded-xl border border-border bg-surface p-3">
					<div class="aspect-[2/3] w-16 shrink-0 overflow-hidden rounded-lg bg-sunken sm:w-20">
						<TmdbImage
							path={download.posterPath}
							kind="poster"
							alt=""
							sizes="5rem"
							class="size-full object-cover"
						/>
					</div>
					<div class="flex min-w-0 flex-1 flex-col gap-1">
						<h2 class="text-lg leading-snug font-semibold">
							<a href={titleHref(download.title.kind, download.title.id)} class="hover:underline">
								{download.title.name}
							</a>
						</h2>
						{#if download.media.kind === 'episode'}
							<p class="text-md text-fg-2">
								{m.library_episode({
									season: String(download.media.season),
									episode: String(download.media.episode)
								})}
								{#if download.episodeName !== undefined}
									<span aria-hidden="true">·</span>
									{download.episodeName}
								{/if}
							</p>
						{/if}
						<p class="text-sm break-words text-muted">{statusText(download)}</p>
						{#if download.status !== 'finished'}
							<Progress
								label={m.downloads_progress()}
								hideLabel
								value={download.fraction * 100}
								class="mt-1"
							/>
						{/if}
						<div class="mt-2 flex flex-wrap gap-2">
							{#if canPause(download.status)}
								<Button
									variant="tint"
									size="lg"
									onclick={() => {
										downloads.pause(download.id);
									}}
								>
									<PauseIcon aria-hidden="true" />
									{m.action_pause()}
								</Button>
							{:else if canResume(download.status)}
								<Button
									variant="tint"
									size="lg"
									onclick={() => {
										downloads.resume(download.id);
									}}
								>
									{#if download.status === 'failed'}
										<RefreshIcon aria-hidden="true" />
										{m.action_retry()}
									{:else}
										<PlayIcon aria-hidden="true" />
										{m.action_resume_download()}
									{/if}
								</Button>
							{/if}
							{#if download.status === 'finished'}
								<Button
									variant="tint"
									size="lg"
									onclick={() => {
										downloads.remove(download.id);
									}}
								>
									<CloseIcon aria-hidden="true" />
									{m.action_remove()}
								</Button>
							{:else}
								<AlertDialog
									title={m.downloads_remove_unfinished_title()}
									description={m.downloads_remove_unfinished_description({
										name: downloadName(download)
									})}
									cancelLabel={m.downloads_keep()}
									actionLabel={m.downloads_remove_unfinished_action()}
									triggerClass={buttonVariants({ variant: 'tint', size: 'lg' })}
									onAction={() => {
										downloads.remove(download.id);
									}}
								>
									{#snippet trigger()}
										<CloseIcon aria-hidden="true" />
										{m.action_cancel()}
									{/snippet}
								</AlertDialog>
							{/if}
						</div>
					</div>
				</li>
			{/each}
		</ul>
	{/if}
</div>
