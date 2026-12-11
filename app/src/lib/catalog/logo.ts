/**
 * Which of a title's logos the title page and the featured banner show: TMDB's best-voted logo in
 * English, else its best-voted logo without text (no `iso_639_1`). Logos are requested with
 * `include_image_language=en,null`, which TMDB returns sorted by votes.
 * @module
 */

import * as v from 'valibot';
import type { ImagePath } from './images.ts';
import { listOf, optionalImageField, optionalTextField } from './tmdb-fields.ts';

/** A logo's width over its height; anything but a positive number reads as missing. */
const aspectRatioField = v.fallback(
	v.pipe(
		v.nullish(v.pipe(v.number(), v.finite(), v.gtValue(0))),
		v.transform((ratio) => ratio ?? undefined)
	),
	undefined
);

const logoSchema = v.object({
	file_path: optionalImageField,
	iso_639_1: optionalTextField,
	aspect_ratio: aspectRatioField
});

/** Validates the `images` TMDB appends to a title (only its logos are used). */
export const imagesSchema = v.object({ logos: listOf(logoSchema) });

/** A title's images, as TMDB lists them, validated. */
export type Images = v.InferOutput<typeof imagesSchema>;

/** A title's logo: its image, and its width over its height, which sizes it before it loads. */
export interface Logo {
	readonly path: ImagePath;
	readonly aspectRatio: number | undefined;
}

/** The logo to show, or `undefined` when the title has none in English or without text. */
export function chooseLogo(images: Images | undefined): Logo | undefined {
	const logos = images?.logos ?? [];
	const english = logos.find((logo) => logo.iso_639_1 === 'en' && logo.file_path !== undefined);
	const textless = logos.find(
		(logo) => logo.iso_639_1 === undefined && logo.file_path !== undefined
	);
	const chosen = english ?? textless;
	if (chosen?.file_path === undefined) return undefined;
	return { path: chosen.file_path, aspectRatio: chosen.aspect_ratio };
}
