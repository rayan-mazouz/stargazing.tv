<!--
@component
The "Language" setting, in Settings > Appearance and first on the welcome screen: one radio button
per language of the interface, each named in its own language (and marked as that language, so a
screen reader says it right), whatever the interface's. A choice changes the interface at once.
-->
<script lang="ts">
	import { RadioGroup } from 'horizon-design';
	import type { Snippet } from 'svelte';
	import { LANGUAGES, type Language } from '#lib/i18n/language.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';

	const settings = getSettings();

	// The kit's radio group takes a label snippet without arguments: one per language.
	const LABELS: Readonly<Record<Language, Snippet>> = {
		en: englishLabel,
		fr: frenchLabel
	};
</script>

{#snippet name(language: Language)}
	<span lang={language}>{m.language_name({}, { locale: language })}</span>
{/snippet}

{#snippet englishLabel()}{@render name('en')}{/snippet}
{#snippet frenchLabel()}{@render name('fr')}{/snippet}

<RadioGroup
	label={m.settings_language()}
	size="lg"
	orientation="horizontal"
	value={settings.language}
	items={LANGUAGES.map((language) => ({ value: language, label: LABELS[language] }))}
	onValueChange={(details: { value: string | null }) => {
		const language = LANGUAGES.find((each) => each === details.value);
		if (language !== undefined) settings.update({ language });
	}}
/>
