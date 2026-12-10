<!--
@component
"Skip intro", "Skip recap" or "Skip credits" while that part plays (AGENTS.md, Player), above the
controls' corner, shown even while the controls hide. Skipping the credits plays the next episode
when there is one. For a remote, keyboard or controller user (the last input) whose focus is on
the picture, the button takes the focus as it shows, so `select` skips (left and right still
seek, as from the picture); when it goes, a focus it
held returns to the picture.
-->
<script lang="ts">
	import { Button } from 'horizon-design';
	import { getInput } from '#lib/input/input-controller.ts';
	import SkipIcon from '~icons/mingcute/skip-forward-line';
	import { m } from '#lib/i18n/messages/messages.js';
	import type { SkipKind } from './skip-segments.ts';
	import type { PlayerScreen } from './player-screen.svelte.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	const LABELS: Readonly<Record<SkipKind, () => string>> = {
		intro: m.player_skip_intro,
		recap: m.player_skip_recap,
		outro: m.player_skip_credits
	};

	const input = getInput();

	/** The mark of the button while it holds the focus it took by itself, as it showed. */
	const FOCUS_TAKEN = 'data-focus-taken';

	const skip = $derived(screen.activeSkip);

	/** Whether the button has the focus, kept as it changes: removing it would drop the focus. */
	let focused = false;

	/**
	 * Brings the focus to the button as it shows, for a user of the arrows on the picture, and
	 * gives a focus it still holds back to the picture as it goes (else the focus would fall to a
	 * control near it, the seek bar).
	 */
	function focusForRemote(wrapper: HTMLElement): () => void {
		const button = wrapper.querySelector('button');
		if (button !== null && input.lastInput !== 'pointer' && screen.focusOnPicture()) {
			button.focus({ focusVisible: true });
			// Marked while it keeps that focus, if it took it (an inert or hidden player can't): the
			// picture's keys (Space, left and right) still act.
			if (document.activeElement === button) button.setAttribute(FOCUS_TAKEN, '');
		}
		return () => {
			if (focused) screen.focusPicture();
			focused = false;
		};
	}
	const hidden = $derived(skip?.kind === 'outro' && screen.nextCard.state.kind === 'shown');
</script>

{#if skip !== undefined && !hidden && screen.player.status === 'playing'}
	<div
		class="absolute right-4 bottom-32 sm:right-8"
		{@attach focusForRemote}
		onfocusin={() => (focused = true)}
		onfocusout={(event) => {
			focused = false;
			if (event.target instanceof Element) event.target.removeAttribute(FOCUS_TAKEN);
		}}
	>
		<Button
			variant="art"
			size="lg"
			data-skip-button
			onclick={() => {
				// The button goes as the part is skipped: the focus returns to the picture first.
				if (focused) screen.focusPicture();
				screen.skip(skip);
			}}
		>
			{LABELS[skip.kind]()}
			<SkipIcon aria-hidden="true" />
		</Button>
	</div>
{/if}
