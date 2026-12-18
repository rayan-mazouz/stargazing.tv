<!--
@component
An image from TMDB: its URL and `srcset` built by the catalog from a validated path, with its
intrinsic size (at the image's own aspect ratio when TMDB gives it, as for logos), so the layout
never shifts while it loads, and `decoding="async"`. Images below the
fold load lazily; the first screen's pass `loading="eager"`. An image still loading fades in once
it has arrived, rather than painting in pieces (unless motion or the effects are reduced). Renders
nothing without a path: the caller shows its own placeholder.
-->
<script lang="ts" generics="Kind extends ImageKind">
	import {
		imageSourceSet,
		imageUrl,
		IMAGE_SIZES,
		type ImageKind,
		type ImagePath
	} from './images.ts';

	let {
		path,
		kind,
		alt,
		sizes,
		loading = 'lazy',
		fetchpriority = 'auto',
		aspectRatio,
		class: className = ''
	}: {
		path: ImagePath | undefined;
		kind: Kind;
		/** The image's text alternative; `''` for a decorative image. */
		alt: string;
		/** Which width the image takes, for the browser to pick from the `srcset`. */
		sizes: string;
		loading?: 'lazy' | 'eager';
		/** `high` for the image the screen is about (a backdrop), `low` for many small ones (posters). */
		fetchpriority?: 'high' | 'auto' | 'low';
		/** The image's width over its height, when it differs from its kind's usual one. */
		aspectRatio?: number | undefined;
		class?: string;
	} = $props();

	/** The intrinsic size of each kind, at the ratio TMDB serves it. */
	const DIMENSIONS: Readonly<Record<ImageKind, readonly [number, number]>> = {
		poster: [342, 513],
		backdrop: [1280, 720],
		logo: [500, 200],
		profile: [185, 278],
		still: [300, 169]
	};

	const dimensions = $derived.by((): readonly [number, number] => {
		const [width, height] = DIMENSIONS[kind];
		return aspectRatio === undefined ? [width, height] : [Math.round(height * aspectRatio), height];
	});
	/** Hides the image until it has loaded, so it fades in whole. */
	function fadeIn(image: HTMLImageElement): () => void {
		if (image.complete) return () => undefined;
		image.dataset['loading'] = '';
		const shown = (): void => {
			delete image.dataset['loading'];
		};
		image.addEventListener('load', shown, { once: true });
		image.addEventListener('error', shown, { once: true });
		return () => {
			image.removeEventListener('load', shown);
			image.removeEventListener('error', shown);
		};
	}

	/** The fallback `src`, for engines that ignore `srcset`: the middle size. */
	const fallbackSize = $derived(IMAGE_SIZES[kind][Math.floor(IMAGE_SIZES[kind].length / 2)]);
</script>

{#if path !== undefined && fallbackSize !== undefined}
	<img
		src={imageUrl(path, kind, fallbackSize)}
		srcset={imageSourceSet(path, kind)}
		{sizes}
		{alt}
		width={dimensions[0]}
		height={dimensions[1]}
		{loading}
		{fetchpriority}
		decoding="async"
		class={[
			'transition-opacity duration-(--duration-base) ease-standard data-loading:opacity-0 motion-reduce:transition-none effects-reduced:transition-none',
			className
		]}
		{@attach fadeIn}
	/>
{/if}
