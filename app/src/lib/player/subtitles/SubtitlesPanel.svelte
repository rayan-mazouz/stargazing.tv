<!--
@component
The player's subtitles (AGENTS.md, Player): off, or one choice per language offered (English,
the preferred language and the one chosen; the others behind "More languages"), which shows
that language's best file (the provider's captions first, timed to its cut; see
`subtitle-sources`); a gear beside a language opens its files to pick from, the one showing
marked; "Load a file…" opens an SRT or WebVTT file from the device. In the list, right on a
language reaches its gear and left comes back; right from a gear or a file leaves the list for
what follows, and left reaches the close button. The panel opens with the focus on the
current choice (`data-autofocus`), not on the style's first field. Below: whether the file loads
or why it can't be read, the timing offset for a file out of sync (steps of 0.1 s, for this
video), and the subtitle style.
-->
<script lang="ts">
	import { Button, iconButtonVariants, IconButton, Sheet } from 'horizon-design';
	import { tick } from 'svelte';
	import EarlierIcon from '~icons/mingcute/minus-circle-line';
	import LaterIcon from '~icons/mingcute/add-circle-line';
	import PickFileIcon from '~icons/mingcute/settings-3-line';
	import SubtitlesIcon from '~icons/mingcute/subtitle-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getInput } from '#lib/input/input-controller.ts';
	import { focusables, moveFocus } from '#lib/input/spatial-navigation.ts';
	import {
		FIRST_LANGUAGE,
		groupByLanguage,
		type SubtitleSource
	} from '#lib/streams/subtitle-sources.ts';
	import { subtitleLanguageName, type PlayerScreen } from '../player-screen.svelte.ts';
	import type { SubtitleFileError } from './subtitle-file.ts';
	import SubtitleStyleSettings from './SubtitleStyleSettings.svelte';

	let { screen, triggerClass }: { screen: PlayerScreen; triggerClass: string } = $props();

	const track = $derived(screen.subtitles);
	const groups = $derived(groupByLanguage(screen.player.subtitles));
	const choice = $derived(track.choice);

	/** The language whose files the gear shows, one at a time. */
	let expandedLanguage = $state<string | undefined>();

	/**
	 * The files the gear's expansion lists: the merged, rank-ordered ones while that language
	 * shows (duplicates gone), or the language's own otherwise (they merge when it shows).
	 */
	function fileChoices(group: { language: string; sources: (typeof groups)[number]['sources'] }) {
		return track.offering?.language === group.language ? track.offering.sources : group.sources;
	}

	/**
	 * Whether every language shows, rather than the few most wanted ones: from "More languages",
	 * until the panel closes; and from the start while a language other than English shows.
	 */
	let allLanguages = $state(false);
	const preferred = $derived(screen.settings.subtitles.subtitleLanguage);
	/** English, the preferred language and the one chosen, then the others behind "More". */
	const shownGroups = $derived(
		allLanguages
			? groups
			: groups.filter(
					({ language }) =>
						language === FIRST_LANGUAGE ||
						language === preferred ||
						(choice.kind === 'language' && choice.language === language)
				)
	);
	const hiddenCount = $derived(groups.length - shownGroups.length);

	/** Shows every language, the focus on the first one that was hidden. */
	async function showAllLanguages(list: HTMLElement | null): Promise<void> {
		const firstHidden = groups.find((group) => !shownGroups.includes(group));
		allLanguages = true;
		await tick();
		const button = list?.querySelector(
			`[data-language="${CSS.escape(firstHidden?.language ?? '')}"]`
		);
		if (button instanceof HTMLElement) button.focus({ focusVisible: true });
	}

	let fileInput: HTMLInputElement | undefined = $state();

	const input = getInput();

	/**
	 * In the list of choices, right leaves it for what follows (loading a file, then the timing and
	 * the style) and left reaches the panel's close button, so a remote never walks the whole list
	 * to get past it.
	 */
	function listShortcuts(list: HTMLElement): () => void {
		const panel = (): HTMLElement | null => list.closest('[role="dialog"]');
		const leave = (target: HTMLElement | undefined): boolean => {
			if (!list.contains(document.activeElement) || target === undefined) return false;
			moveFocus(target);
			return true;
		};
		/** The language row the focus is in, when it is on its language or its gear. */
		const focusedRow = (): HTMLElement | undefined => {
			const row = document.activeElement?.closest('[data-language-row]');
			return row instanceof HTMLElement && list.contains(row) ? row : undefined;
		};
		const stopRight = input.handle('right', () => {
			// On a language, right reaches its gear before it leaves the list.
			const gear = focusedRow()?.querySelector('[data-pick-file]');
			if (gear instanceof HTMLElement && gear !== document.activeElement) {
				moveFocus(gear);
				return true;
			}
			const scope = panel();
			const after = scope === null ? [] : focusables(scope);
			return leave(
				after.find(
					(element) =>
						!list.contains(element) &&
						(list.compareDocumentPosition(element) & Node.DOCUMENT_POSITION_FOLLOWING) !== 0
				)
			);
		});
		const stopLeft = input.handle('left', () => {
			// On a gear, left goes back to its language.
			const language = focusedRow()?.querySelector('[data-language]');
			if (language instanceof HTMLElement && language !== document.activeElement) {
				moveFocus(language);
				return true;
			}
			const close = panel()?.querySelector(
				'[data-part="close-trigger"], [data-slot="sheet-close"]'
			);
			return leave(close instanceof HTMLElement ? close : undefined);
		});
		return () => {
			stopRight();
			stopLeft();
		};
	}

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

	/** A file's label: its own name when it has one, or what it is. */
	function sourceLabel(source: SubtitleSource): string {
		const base =
			source.origin === 'provider'
				? m.subtitles_provider_captions()
				: (source.name ?? m.subtitles_provider_captions());
		return source.hearingImpaired ? `${base} · ${m.subtitles_hearing_impaired()}` : base;
	}

	const option =
		'flex min-h-touch-target w-full items-center gap-2 rounded-lg px-3 py-2 text-start text-md hover:bg-hover focus-visible:outline-2 focus-visible:outline-primary aria-pressed:bg-primary-subtle aria-pressed:text-primary';
</script>

<Sheet
	title={m.player_subtitles()}
	closeLabel={m.action_close()}
	triggerLabel={m.player_subtitles()}
	triggerClass={iconButtonVariants({ variant: 'ghost', size: 'md', className: triggerClass })}
	side="right"
	frosted
	open={screen.panel === 'subtitles'}
	onOpenChange={(details: { open: boolean }) => {
		screen.panel = details.open ? 'subtitles' : undefined;
		// Each opening starts on the few most wanted languages, unless another one shows.
		if (details.open) {
			allLanguages = choice.kind === 'language' && choice.language !== FIRST_LANGUAGE;
		}
	}}
>
	{#snippet triggerIcon()}<SubtitlesIcon />{/snippet}
	<div class="flex flex-col gap-6">
		<div class="flex flex-col gap-1">
			<!-- The choices take half the panel at most, scrolling within it, so the style stays near. -->
			<div
				class="-m-1 flex max-h-[50dvh] flex-col gap-1 overflow-y-auto p-1"
				{@attach listShortcuts}
			>
				<button
					type="button"
					class={option}
					aria-pressed={choice.kind === 'off'}
					data-autofocus={choice.kind === 'off' ? '' : undefined}
					onclick={() => {
						track.off();
					}}
				>
					{m.subtitles_off()}
				</button>
				{#each shownGroups as group (group.language)}
					<div class="flex w-full items-center" data-language-row>
						<button
							type="button"
							class={[option, 'min-w-0 flex-1']}
							data-language={group.language}
							aria-pressed={choice.kind === 'language' && choice.language === group.language}
							data-autofocus={choice.kind === 'language' && choice.language === group.language
								? ''
								: undefined}
							onclick={() => {
								track.select(group.language, group.sources);
							}}
						>
							{subtitleLanguageName(group.language)}
						</button>
						<IconButton
							label={m.subtitles_pick_file()}
							variant="ghost"
							size="md"
							data-pick-file
							aria-expanded={expandedLanguage === group.language}
							onclick={() => {
								expandedLanguage = expandedLanguage === group.language ? undefined : group.language;
							}}
						>
							<PickFileIcon />
						</IconButton>
					</div>
					{#if expandedLanguage === group.language}
						{#each fileChoices(group) as source (source.id)}
							<button
								type="button"
								class={[option, 'ps-10 text-sm']}
								aria-pressed={track.showingSource?.id === source.id}
								onclick={() => {
									track.selectFile(source, group.sources);
								}}
							>
								<span class="min-w-0 flex-1 truncate">{sourceLabel(source)}</span>
							</button>
						{/each}
					{/if}
				{/each}
				{#if hiddenCount > 0}
					<button
						type="button"
						class={option}
						onclick={(event) => {
							void showAllLanguages(event.currentTarget.parentElement);
						}}
					>
						{m.subtitles_more_languages({ count: String(hiddenCount) })}
					</button>
				{/if}
				{#if choice.kind === 'file'}
					<button type="button" class={option} aria-pressed="true" data-autofocus>
						<span class="min-w-0 flex-1 break-words">{choice.name}</span>
					</button>
				{/if}
			</div>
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
				class="mt-3 self-start"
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
