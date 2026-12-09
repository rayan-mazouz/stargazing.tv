<!--
@component
The invite code's form, first on the download page: the code field and its button, and under
them, in a live region, where the lookup is (checking, refused, failed, or the version found).
The field has no `name` and the policy allows no form action, so the code can never be sent
anywhere as a form: only its SHA-256 is, by the lookup.
-->
<script lang="ts">
	import { Button, Input } from 'horizon-design';
	import KeyIcon from '~icons/mingcute/key-2-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { DownloadAccess, DownloadAccessError } from './download-access.svelte.ts';

	let { access }: { access: DownloadAccess } = $props();

	/** Room enough for the longest code (64 letters and digits) written with spaces or dashes. */
	const MAX_TYPED_LENGTH = 128;

	const state = $derived(access.state);
	const refused = $derived(
		state.status === 'failed' && (state.error === 'wrongCode' || state.error === 'invalidCode')
	);

	function errorMessage(error: DownloadAccessError): string {
		switch (error) {
			case 'invalidCode':
				return m.download_code_invalid();
			case 'wrongCode':
				return m.download_code_wrong();
			case 'network':
			case 'timeout':
				return m.download_code_unreachable();
			case 'upstream':
			case 'invalidResponse':
				return m.download_code_unavailable();
			default: {
				const unknown: never = error;
				return unknown;
			}
		}
	}

	const message = $derived.by((): string | undefined => {
		switch (state.status) {
			case 'locked':
				return undefined;
			case 'checking':
				return m.download_code_checking();
			case 'unlocked':
				return m.download_release({ version: state.release.release });
			case 'noRelease':
				return m.download_code_accepted();
			case 'failed':
				return errorMessage(state.error);
			default: {
				const unknown: never = state;
				return unknown;
			}
		}
	});

	function submit(event: SubmitEvent): void {
		event.preventDefault();
		void access.unlock();
	}
</script>

<svelte:window onhashchange={access.readAddress} />

<form
	class="flex flex-col gap-3 rounded-xl border border-border bg-surface/70 p-5 inset-shadow-highlight backdrop-blur-xl reduced-transparency:bg-surface reduced-transparency:backdrop-blur-none"
	onsubmit={submit}
	{@attach access.attach}
>
	<label for="invite-code" class="text-lg font-semibold">
		{m.download_code_label()}
	</label>
	<p id="invite-code-hint" class="text-md text-fg-2">{m.download_code_hint()}</p>
	<div class="flex flex-col gap-2 sm:flex-row">
		<Input
			id="invite-code"
			size="lg"
			class="sm:flex-1"
			bind:value={access.input}
			invalid={refused}
			autocomplete="off"
			autocapitalize="none"
			spellcheck="false"
			enterkeyhint="go"
			maxlength={MAX_TYPED_LENGTH}
			aria-describedby="invite-code-hint invite-code-status"
		>
			{#snippet start()}
				<KeyIcon aria-hidden="true" />
			{/snippet}
		</Input>
		<Button type="submit" variant="primary" size="lg" loading={state.status === 'checking'}>
			{m.download_code_submit()}
		</Button>
	</div>
	<p
		id="invite-code-status"
		role="status"
		class={['text-md', state.status === 'failed' ? 'text-danger' : 'text-fg-2']}
	>
		{message ?? ''}
	</p>
</form>
