<!--
@component
The display name for watch-together rooms (AGENTS.md, Display names): typed, then normalized and
checked as the room checks it (1 to 32 characters), and saved in the settings when it is
complete (on Enter or leaving the field). `value` is the text typed, for the forms around it.
-->
<script lang="ts">
	import { MAX_DISPLAY_NAME_LENGTH } from '@stargazing/room-protocol';
	import { Field, Input } from 'horizon-design';
	import { formatInteger } from '#lib/i18n/format.ts';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import { readDisplayName, saveDisplayName } from './display-name-draft.ts';

	let { value = $bindable() }: { value: string } = $props();

	const settings = getSettings();

	/** Whether the user left the field once: an empty name is only an error after that. */
	let touched = $state(false);
	const invalid = $derived(touched && readDisplayName(value) === undefined);
</script>

<Field
	label={m.together_display_name()}
	helperText={m.together_display_name_help({ max: formatInteger(MAX_DISPLAY_NAME_LENGTH) })}
	errorText={m.together_display_name_invalid({ max: formatInteger(MAX_DISPLAY_NAME_LENGTH) })}
	{invalid}
>
	<Input
		size="lg"
		bind:value
		autocomplete="nickname"
		enterkeyhint="done"
		spellcheck="false"
		onchange={() => {
			touched = true;
			saveDisplayName(settings, value);
		}}
	/>
</Field>
