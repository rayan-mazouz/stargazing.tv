<!--
@component
The "Colour theme" setting, in Settings > Appearance: one radio button per colour theme, each
named and shown by a swatch of its page, surface, primary and text colours in the light or dark
theme in effect. The swatch draws the theme's own tokens, previewed on the swatch itself through
`data-colour-theme` and `data-theme`, so it writes no colour.
-->
<script lang="ts">
	import { RadioGroup, theme } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { COLOUR_THEMES, type ColourTheme } from './colour-themes.ts';

	const settings = getSettings();

	const NAMES: Readonly<Record<ColourTheme, () => string>> = {
		default: m.settings_colour_theme_default,
		ocean: m.settings_colour_theme_ocean,
		sunset: m.settings_colour_theme_sunset,
		forest: m.settings_colour_theme_forest,
		orchid: m.settings_colour_theme_orchid,
		graphite: m.settings_colour_theme_graphite
	};

	// The kit's radio group takes a label snippet without arguments: one per theme.
	const LABELS: Readonly<Record<ColourTheme, Snippet>> = {
		default: defaultLabel,
		ocean: oceanLabel,
		sunset: sunsetLabel,
		forest: forestLabel,
		orchid: orchidLabel,
		graphite: graphiteLabel
	};
</script>

{#snippet swatch(colourTheme: ColourTheme)}
	<span class="flex items-center gap-3">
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

{#snippet defaultLabel()}{@render swatch('default')}{/snippet}
{#snippet oceanLabel()}{@render swatch('ocean')}{/snippet}
{#snippet sunsetLabel()}{@render swatch('sunset')}{/snippet}
{#snippet forestLabel()}{@render swatch('forest')}{/snippet}
{#snippet orchidLabel()}{@render swatch('orchid')}{/snippet}
{#snippet graphiteLabel()}{@render swatch('graphite')}{/snippet}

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
