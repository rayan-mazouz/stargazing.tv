<!--
@component
The subtitle style (AGENTS.md, Player): size, text colour, background colour and opacity, edge,
weight and vertical position, each from its fixed choices (colours from the token palette), with
a sample in that style. Shared by the settings page and the player's subtitles panel; each change
applies at once and is saved.
-->
<script lang="ts">
	import { NativeSelect } from 'horizon-design';
	import { formatPercent } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import {
		SUBTITLE_BACKGROUND_COLOURS,
		SUBTITLE_BACKGROUND_OPACITIES,
		SUBTITLE_COLOUR_TOKENS,
		SUBTITLE_EDGES,
		SUBTITLE_POSITIONS,
		SUBTITLE_SIZES,
		SUBTITLE_TEXT_COLOURS,
		SUBTITLE_SIZE_SCALES,
		SUBTITLE_WEIGHTS,
		type SubtitleBackgroundColour,
		type SubtitleEdge,
		type SubtitleSize,
		type SubtitleStyle,
		type SubtitleTextColour,
		type SubtitleWeight
	} from './subtitle-style.ts';

	const settings = getSettings();
	const style = $derived(settings.subtitles.subtitleStyle);

	/** One setting: its label, its choices, the one in effect, and how to choose. */
	interface Field {
		readonly key: keyof SubtitleStyle;
		readonly label: string;
		readonly options: readonly { readonly value: string; readonly name: string }[];
		readonly value: string;
		readonly select: (value: string) => void;
	}

	/** The setting of `key`, offering `choices`, each named by `name`. */
	function field<Key extends keyof SubtitleStyle>(
		key: Key,
		label: string,
		choices: readonly SubtitleStyle[Key][],
		name: (choice: SubtitleStyle[Key]) => string
	): Field {
		return {
			key,
			label,
			options: choices.map((choice) => ({ value: String(choice), name: name(choice) })),
			value: String(style[key]),
			select: (value) => {
				const choice = choices.find((each) => String(each) === value);
				if (choice === undefined) return;
				const current = settings.subtitles.subtitleStyle;
				settings.update({ subtitleStyle: { ...current, [key]: choice } });
			}
		};
	}

	const COLOUR_NAMES: Readonly<
		Record<SubtitleTextColour | SubtitleBackgroundColour, () => string>
	> = {
		white: m.subtitles_colour_white,
		yellow: m.subtitles_colour_yellow,
		blue: m.subtitles_colour_blue,
		green: m.subtitles_colour_green,
		black: m.subtitles_colour_black
	};
	const SIZE_NAMES: Readonly<Record<SubtitleSize, () => string>> = {
		small: m.subtitles_size_small,
		medium: m.subtitles_size_medium,
		large: m.subtitles_size_large,
		largest: m.subtitles_size_largest
	};
	const EDGE_NAMES: Readonly<Record<SubtitleEdge, () => string>> = {
		none: m.subtitles_edge_none,
		shadow: m.subtitles_edge_shadow,
		outline: m.subtitles_edge_outline
	};
	const WEIGHT_NAMES: Readonly<Record<SubtitleWeight, () => string>> = {
		regular: m.subtitles_weight_regular,
		bold: m.subtitles_weight_bold
	};

	const fields: readonly Field[] = $derived([
		field('size', m.subtitles_size(), SUBTITLE_SIZES, (choice) => SIZE_NAMES[choice]()),
		field('textColour', m.subtitles_text_colour(), SUBTITLE_TEXT_COLOURS, (choice) =>
			COLOUR_NAMES[choice]()
		),
		field(
			'backgroundColour',
			m.subtitles_background_colour(),
			SUBTITLE_BACKGROUND_COLOURS,
			(choice) => COLOUR_NAMES[choice]()
		),
		field(
			'backgroundOpacity',
			m.subtitles_background_opacity(),
			SUBTITLE_BACKGROUND_OPACITIES,
			(choice) => (choice === 0 ? m.subtitles_background_none() : formatPercent(choice * 100))
		),
		field('edge', m.subtitles_edge(), SUBTITLE_EDGES, (choice) => EDGE_NAMES[choice]()),
		field('weight', m.subtitles_weight(), SUBTITLE_WEIGHTS, (choice) => WEIGHT_NAMES[choice]()),
		field('position', m.subtitles_position(), SUBTITLE_POSITIONS, (choice) =>
			m.subtitles_position_from_bottom({ percent: formatPercent(choice) })
		)
	]);
</script>

<div class="flex flex-col gap-4">
	<div
		data-theme="dark"
		aria-hidden="true"
		class="flex min-h-24 items-end justify-center rounded-lg bg-sunken p-4"
	>
		<span
			class={[
				'rounded-[0.15em] bg-[color-mix(in_oklab,var(--subtitle-background)_calc(var(--subtitle-opacity)*1%),transparent)] px-[0.3em] text-[calc(var(--subtitle-scale)*1.25rem)] text-(color:--subtitle-colour)',
				style.weight === 'bold' ? 'font-bold' : 'font-medium',
				style.edge === 'shadow' &&
					'[text-shadow:0_0.04em_0.08em_var(--sunken),0_0_0.2em_var(--sunken)]',
				style.edge === 'outline' &&
					'[-webkit-text-stroke:0.12em_var(--sunken)] [paint-order:stroke_fill]'
			]}
			style:--subtitle-scale={SUBTITLE_SIZE_SCALES[style.size]}
			style:--subtitle-colour={SUBTITLE_COLOUR_TOKENS[style.textColour]}
			style:--subtitle-background={SUBTITLE_COLOUR_TOKENS[style.backgroundColour]}
			style:--subtitle-opacity={style.backgroundOpacity * 100}
		>
			{m.subtitles_sample()}
		</span>
	</div>
	<div class="grid gap-3 sm:grid-cols-2">
		{#each fields as field (field.key)}
			<label class="flex flex-col gap-1 text-md font-medium">
				{field.label}
				<NativeSelect
					size="lg"
					class="min-h-12"
					value={field.value}
					onchange={(event: Event & { currentTarget: HTMLSelectElement }) => {
						field.select(event.currentTarget.value);
					}}
				>
					{#each field.options as option (option.value)}
						<option value={option.value}>{option.name}</option>
					{/each}
				</NativeSelect>
			</label>
		{/each}
	</div>
</div>
