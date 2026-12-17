<!--
@component
The Download action of a movie or an episode (AGENTS.md, Downloads). Before its download exists,
a button that adds it, asking the shell where to save it first (the desktop's save dialog), with
the preferred subtitles; once it exists, a link to the Downloads page saying where it stands.
`compact` makes both icon-only (an episode's row), named by their tooltip. Why a download
couldn't be added shows beside it, in a live region. Nothing shows outside the shells.
-->
<script lang="ts">
	import { Button, buttonVariants, IconButton, iconButtonVariants, Tooltip } from 'horizon-design';
	import CheckIcon from '~icons/mingcute/check-line';
	import DownloadIcon from '~icons/mingcute/download-2-line';
	import { resolve } from '$app/paths';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { buttonText, failureText } from './download-text.ts';
	import { getDownloads, type DownloadItem } from './downloads-state.svelte.ts';

	let {
		item,
		label,
		compact = false,
		variant = 'art'
	}: {
		item: DownloadItem;
		/** The button's text, or its tooltip when compact. */
		label: string;
		compact?: boolean;
		variant?: 'art' | 'tint';
	} = $props();

	const downloads = getDownloads();
	const settings = getSettings();

	const download = $derived(downloads.downloadOf(item.media));
	let adding = $state(false);
	let problem = $state<string | undefined>();

	async function add(): Promise<void> {
		if (adding) return;
		adding = true;
		problem = undefined;
		const added = await downloads.add(
			item,
			settings.subtitles.subtitleLanguage,
			settings.player.animeAudio,
			settings.player.audioLanguage
		);
		adding = false;
		if (!added.ok) {
			problem = added.error === 'listFull' ? m.downloads_list_full() : failureText(added.error);
		}
	}
</script>

{#if downloads.available}
	{#if download === undefined}
		{#if compact}
			<IconButton {label} {variant} size="lg" disabled={adding} onclick={add}>
				<DownloadIcon />
			</IconButton>
		{:else}
			<Button {variant} size="lg" disabled={adding} onclick={add}>
				<DownloadIcon aria-hidden="true" />
				{label}
			</Button>
		{/if}
	{:else if compact}
		<Tooltip content={buttonText(download)}>
			{#snippet trigger(props)}
				<a
					{...props}
					href={resolve('/downloads')}
					aria-label={buttonText(download)}
					class={iconButtonVariants({ variant, size: 'lg' })}
				>
					{#if download.status === 'finished'}
						<CheckIcon aria-hidden="true" />
					{:else}
						<DownloadIcon aria-hidden="true" />
					{/if}
				</a>
			{/snippet}
		</Tooltip>
	{:else}
		<a href={resolve('/downloads')} class={buttonVariants({ variant, size: 'lg' })}>
			{#if download.status === 'finished'}
				<CheckIcon aria-hidden="true" />
			{:else}
				<DownloadIcon aria-hidden="true" />
			{/if}
			{buttonText(download)}
		</a>
	{/if}
	<p role="status" class="basis-full text-md text-fg empty:hidden">{problem}</p>
{/if}
