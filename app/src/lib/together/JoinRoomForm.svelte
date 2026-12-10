<!--
@component
Joining a room (AGENTS.md, Room codes and invites): the room's code (typed, unless an invite link
gave it), the display name, and Join, the press that always ends joining. The code field takes
any case, with or without dashes, and reads the letters Crockford base32 leaves out as it
specifies. Joining leaves the room the user is in. While a room is being joined by its code, or
started, Join is off and says which.
-->
<script lang="ts">
	import { formatRoomCode, parseRoomCode, type RoomCode } from '@stargazing/room-protocol';
	import { Button, Field, Input } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getSettings } from '#lib/library/settings-state.svelte.ts';
	import DisplayNameField from './DisplayNameField.svelte';
	import { saveDisplayName } from './display-name-draft.ts';
	import { getTogether } from './together.svelte.ts';

	let { code }: { code?: RoomCode | undefined } = $props();

	const settings = getSettings();
	const together = getTogether();

	let typedCode = $state('');
	let name = $state(settings.displayName ?? '');
	let codeTouched = $state(false);
	let nameRefused = $state(false);

	const parsedCode = $derived(
		code === undefined ? parseRoomCode(typedCode) : { ok: true as const, value: code }
	);
	const codeInvalid = $derived(codeTouched && !parsedCode.ok);

	function join(event: SubmitEvent): void {
		event.preventDefault();
		if (together.entering) return;
		codeTouched = true;
		nameRefused = !saveDisplayName(settings, name);
		if (nameRefused || !parsedCode.ok) return;
		void together.join(parsedCode.value);
	}
</script>

<form class="flex max-w-md flex-col gap-4" onsubmit={join} novalidate>
	{#if code === undefined}
		<Field
			label={m.together_code_field()}
			helperText={m.together_code_help()}
			errorText={m.together_code_invalid()}
			invalid={codeInvalid}
		>
			<Input
				size="lg"
				bind:value={typedCode}
				autocomplete="off"
				autocapitalize="characters"
				spellcheck="false"
				enterkeyhint="go"
				placeholder="7KQ2-M9XD"
				class="font-mono"
				onchange={() => {
					codeTouched = true;
				}}
			/>
		</Field>
	{:else}
		<p class="text-md text-fg-2">
			{m.together_code_label()}
			<span class="font-mono text-2xl font-semibold tracking-wider text-fg">
				{formatRoomCode(code)}
			</span>
		</p>
	{/if}
	<DisplayNameField bind:value={name} />
	{#if nameRefused}
		<p class="text-sm text-danger" role="alert">
			{m.together_display_name_required()}
		</p>
	{/if}
	<div>
		<Button type="submit" variant="primary" size="lg" disabled={together.entering}>
			{together.joining
				? m.together_connecting()
				: together.busy
					? m.together_starting()
					: m.together_join()}
		</Button>
	</div>
</form>
