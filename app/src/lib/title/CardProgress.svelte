<!--
@component
The bar of a card's progress (`TitleCard`), drawn for the eye only: the card says the same to
assistive technology in text. Loaded on demand, with the kit's `Progress` and what it brings,
which nothing else of the first screen uses; the bar shows over the poster, so nothing moves when
it arrives.
-->
<script lang="ts">
	import { Progress } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';

	/** How far the user got, from 0 to 1. */
	let { progress }: { progress: number } = $props();
</script>

<Progress
	label={m.library_progress()}
	hideLabel
	value={progress * 100}
	aria-hidden="true"
	class="absolute inset-x-2 bottom-2 w-auto rounded-full bg-background/70 p-0.5"
/>
