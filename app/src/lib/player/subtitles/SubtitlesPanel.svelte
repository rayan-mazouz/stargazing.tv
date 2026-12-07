<!--
@component
The player's subtitles (AGENTS.md, Player): off, or one of the files offered, grouped by
language, the provider's captions first in each (timed to its cut), each with its file name,
which tells the release it matches; "Load a file…" opens an SRT or WebVTT file from the device.
Below: whether the file loads or why it can't be read, the timing offset for a file out of sync
(steps of 0.1 s, for this video), and the subtitle style.
-->
<script lang="ts">
	import { Badge, Button, iconButtonVariants, IconButton, Sheet } from 'horizon-design';
	import EarlierIcon from '~icons/mingcute/subtract-line';
	import LaterIcon from '~icons/mingcute/add-line';
	import SubtitlesIcon from '~icons/mingcute/subtitle-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { groupByLanguage, type SubtitleSource } from '#lib/streams/subtitle-sources.ts';
	import { subtitleLanguageName, type PlayerScreen } from '../player-screen.svelte.ts';
	import type { SubtitleFileError } from './subtitle-file.ts';
	import SubtitleStyleSettings from './SubtitleStyleSettings.svelte';

	let { screen, triggerClass }: { screen: PlayerScreen; triggerClass: string } = $props();

	const track = $derived(screen.subtitles);
	const groups = $derived(groupByLanguage(screen.player.subtitles));
	const choice = $derived(track.choice);

	let fileInput: HTMLInputElement | undefined = $state();

	function errorMessage(error: SubtitleFileError): string {
		switch (error.kind) {
			case 'tooLarge':
				return m.subtitles_error_too_large();
			case 'invalid':
				return m.subtitles_error_invalid();
			case 'network':
			case 'timeout':
			case 'upstream':
			case 'aborted':
				return m.subtitles_error_network();
			default: {
				const unhandled: never = error.kind;
				return unhandled;
			}
		}
	}

	function selected(source: SubtitleSource): boolean {
		return choice.kind === 'source' && choice.source.id === source.id;
	}

	const option =
		'flex min-h-12 w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-md hover:bg-hover focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary';
</script>

<Sheet
	title={m.player_subtitles()}
	closeLabel={m.action_close()}
	triggerLabel={m.player_subtitles()}
	triggerClass={iconButtonVariants({ variant: 'ghost', size: 'lg', className: triggerClass })}
	side="right"
	frosted
	open={screen.panel === 'subtitles'}
	onOpenChange={(details: { open: boolean }) => {
		screen.panel = details.open ? 'subtitles' : undefined;
	}}
>
	{#snippet triggerIcon()}<SubtitlesIcon />{/snippet}
	<div class="flex flex-col gap-6">
		<div class="flex flex-col gap-1">
			<button
				type="button"
				class={option}
				aria-pressed={choice.kind === 'off'}
				onclick={() => {
					track.off();
				}}
			>
				{m.subtitles_off()}
			</button>
			{#each groups as group (group.language ?? '')}
				<h3 class="mt-3 px-3 text-sm font-semibold text-muted">
					{subtitleLanguageName(group.language)}
				</h3>
				{#each group.sources as source (source.id)}
					<button
						type="button"
						class={option}
						aria-pressed={selected(source)}
						onclick={() => {
							track.select(source);
						}}
					>
						<span class="min-w-0 flex-1 break-words">{source.name}</span>
						{#if source.origin === 'provider'}
							<Badge>{m.subtitles_from_provider()}</Badge>
						{/if}
						{#if source.hearingImpaired}
							<Badge>{m.subtitles_hearing_impaired()}</Badge>
						{/if}
					</button>
				{/each}
			{/each}
			{#if choice.kind === 'file'}
				<button type="button" class={option} aria-pressed="true">
					<span class="min-w-0 flex-1 break-words">{choice.name}</span>
				</button>
			{/if}
			<input
				bind:this={fileInput}
				type="file"
				accept=".srt,.vtt,text/vtt,application/x-subrip"
				class="hidden"
				onchange={(event) => {
					const file = event.currentTarget.files?.[0];
					event.currentTarget.value = '';
					if (file !== undefined) track.loadFile(file);
				}}
			/>
			<Button
				variant="tint"
				size="lg"
				class="mt-3 min-h-12 self-start"
				onclick={() => {
					fileInput?.click();
				}}
			>
				{m.subtitles_load_file()}
			</Button>
		</div>

		<div role="status">
			{#if track.status.kind === 'loading'}
				<p class="text-md text-muted">{m.subtitles_loading()}</p>
			{:else if track.status.kind === 'failed'}
				<p class="text-md text-danger">{errorMessage(track.status.error)}</p>
			{/if}
		</div>

		{#if choice.kind !== 'off'}
			<section class="flex flex-col gap-2" aria-labelledby="subtitle-timing-heading">
				<h3 id="subtitle-timing-heading" class="text-md font-semibold">
					{m.subtitles_timing()}
				</h3>
				<div class="flex items-center gap-2">
					<IconButton
						label={m.subtitles_earlier()}
						variant="default"
						size="lg"
						class="size-12"
						onclick={() => {
							track.shiftOffset(-1);
						}}
					>
						<EarlierIcon />
					</IconButton>
					<output class="min-w-20 text-center text-md tabular-nums">
						{m.subtitles_offset({ seconds: track.offset.toFixed(1) })}
					</output>
					<IconButton
						label={m.subtitles_later()}
						variant="default"
						size="lg"
						class="size-12"
						onclick={() => {
							track.shiftOffset(1);
						}}
					>
						<LaterIcon />
					</IconButton>
					{#if track.offset !== 0}
						<Button
							variant="ghost"
							size="lg"
							class="min-h-12"
							onclick={() => {
								track.resetOffset();
							}}
						>
							{m.subtitles_offset_reset()}
						</Button>
					{/if}
				</div>
			</section>
		{/if}

		<section class="flex flex-col gap-2" aria-labelledby="subtitle-style-heading">
			<h3 id="subtitle-style-heading" class="text-md font-semibold">{m.subtitles_style()}</h3>
			<SubtitleStyleSettings />
		</section>
	</div>
</Sheet>
