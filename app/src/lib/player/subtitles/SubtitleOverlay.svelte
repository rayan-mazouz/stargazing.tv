<!--
@component
The subtitles over the picture (AGENTS.md, Player): the cues showing now, as text, never HTML,
in the style the settings give (size, colours from the token palette, background and its opacity,
edge, weight, and position: a side, top or bottom, and a distance from it in percent of the
picture's height). Its size follows the picture's height, and it keeps clear of the controls'
bars while they show. Read by assistive technology as the cues change would be noise: the
overlay is hidden from it, like the picture.
-->
<script lang="ts">
	import type { PlayerScreen } from '../player-screen.svelte.ts';
	import {
		SUBTITLE_COLOUR_TOKENS,
		SUBTITLE_SIZE_SCALES,
		subtitleOffset,
		subtitleSide
	} from './subtitle-style.ts';

	let { screen }: { screen: PlayerScreen } = $props();

	const style = $derived(screen.settings.subtitles.subtitleStyle);
	const cues = $derived(screen.subtitles.cuesAt(screen.player.position));
	const top = $derived(subtitleSide(style.position) === 'top');
	const offset = $derived(subtitleOffset(style.position));
	/** The controls' bars, above and below the picture, which the subtitles keep clear of. */
	const controlsShown = $derived(screen.controls.visible && !screen.player.appInPictureInPicture);
</script>

<div
	aria-hidden="true"
	class={[
		'[container-type:size] pointer-events-none absolute inset-0 flex flex-col items-center',
		top ? 'justify-start' : 'justify-end'
	]}
>
	<div
		class={[
			'flex max-w-[90%] flex-col items-center gap-[0.1em] text-center leading-tight text-(color:--subtitle-colour) transition-[padding] duration-200 motion-reduce:transition-none',
			'text-[calc(var(--subtitle-scale)*clamp(0.875rem,5cqh,3.25rem))]',
			top ? 'pt-(--subtitle-offset)' : 'pb-(--subtitle-offset)',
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
		style:--subtitle-offset={controlsShown
			? `calc(${String(offset)}cqh + ${top ? '5rem' : '7rem'})`
			: `${String(offset)}cqh`}
	>
		{#each cues as cue (cue)}
			<span
				class="rounded-[0.15em] bg-[color-mix(in_oklab,var(--subtitle-background)_calc(var(--subtitle-opacity)*1%),transparent)] [box-decoration-break:clone] px-[0.3em] whitespace-pre-line"
			>
				{cue.lines.join('\n')}
			</span>
		{/each}
	</div>
</div>
