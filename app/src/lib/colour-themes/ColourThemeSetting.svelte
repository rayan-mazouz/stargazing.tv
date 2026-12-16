<!--
@component
The "Colour theme" setting, in Settings > Appearance and on the welcome screen: one radio button
per colour theme, in pairs, two to a row, a theme beside its companion; each named and shown by a
swatch of its page, surface, primary and text colours in the light or dark theme in effect (the
swatch above the name where a row is too narrow for both side by side, as on a phone, so the
list stays six rows long and the welcome screen's button stays in sight). The swatch draws the theme's own tokens, previewed on the swatch itself through
`data-colour-theme` and `data-theme`, so it writes no colour.
-->
<script lang="ts">
	import { RadioGroup, theme } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { COLOUR_THEMES, type ColourTheme } from './colour-themes.ts';

	const settings = getSettings();

	/**
	 * An option's label: as wide as two options fill a row of the setting's container, a theme
	 * beside its companion (from the row width, it takes the kit's gap between options, 1.25rem,
	 * each option's radio circle and its gap, 1.75rem at the large size, and 1px for rounding);
	 * its swatch beside its name from 21rem on, above it below, where both don't fit side by side.
	 */
	const OPTION_LABEL = [
		'flex w-[calc((100cqw-1.25rem)/2-1.75rem-1px)] flex-col items-start gap-1',
		'@min-[21rem]:flex-row @min-[21rem]:items-center @min-[21rem]:gap-3'
	];

	const NAMES: Readonly<Record<ColourTheme, () => string>> = {
		cobalt: m.settings_colour_theme_cobalt,
		dusk: m.settings_colour_theme_dusk,
		ocean: m.settings_colour_theme_ocean,
		lagoon: m.settings_colour_theme_lagoon,
		sunset: m.settings_colour_theme_sunset,
		dune: m.settings_colour_theme_dune,
		forest: m.settings_colour_theme_forest,
		sage: m.settings_colour_theme_sage,
		orchid: m.settings_colour_theme_orchid,
		sakura: m.settings_colour_theme_sakura,
		graphite: m.settings_colour_theme_graphite,
		fog: m.settings_colour_theme_fog
	};

	// The kit's radio group takes a label snippet without arguments: one per theme.
	const LABELS: Readonly<Record<ColourTheme, Snippet>> = {
		cobalt: cobaltLabel,
		dusk: duskLabel,
		ocean: oceanLabel,
		lagoon: lagoonLabel,
		sunset: sunsetLabel,
		dune: duneLabel,
		forest: forestLabel,
		sage: sageLabel,
		orchid: orchidLabel,
		sakura: sakuraLabel,
		graphite: graphiteLabel,
		fog: fogLabel
	};
</script>

{#snippet swatch(colourTheme: ColourTheme)}
	<span class={OPTION_LABEL}>
		<span
			data-colour-theme={colourTheme}
			data-theme={theme.resolved}
			class="flex h-7 w-12 shrink-0 gap-1 rounded-md border border-border-strong bg-background p-1"
		>
			<span class="flex-1 rounded-sm bg-surface"></span>
			<span class="flex-1 rounded-sm bg-primary"></span>
			<span class="flex-1 rounded-sm bg-fg"></span>
		</span>
		<span>{NAMES[colourTheme]()}</span>
	</span>
{/snippet}

{#snippet cobaltLabel()}{@render swatch('cobalt')}{/snippet}
{#snippet duskLabel()}{@render swatch('dusk')}{/snippet}
{#snippet oceanLabel()}{@render swatch('ocean')}{/snippet}
{#snippet lagoonLabel()}{@render swatch('lagoon')}{/snippet}
{#snippet sunsetLabel()}{@render swatch('sunset')}{/snippet}
{#snippet duneLabel()}{@render swatch('dune')}{/snippet}
{#snippet forestLabel()}{@render swatch('forest')}{/snippet}
{#snippet sageLabel()}{@render swatch('sage')}{/snippet}
{#snippet orchidLabel()}{@render swatch('orchid')}{/snippet}
{#snippet sakuraLabel()}{@render swatch('sakura')}{/snippet}
{#snippet graphiteLabel()}{@render swatch('graphite')}{/snippet}
{#snippet fogLabel()}{@render swatch('fog')}{/snippet}

<div class="@container">
	<RadioGroup
		label={m.settings_colour_theme()}
		size="lg"
		orientation="horizontal"
		value={settings.colourTheme}
		items={COLOUR_THEMES.map((colourTheme) => ({ value: colourTheme, label: LABELS[colourTheme] }))}
		onValueChange={(details: { value: string | null }) => {
			const colourTheme = COLOUR_THEMES.find((each) => each === details.value);
			if (colourTheme !== undefined) settings.update({ colourTheme });
		}}
	/>
</div>
