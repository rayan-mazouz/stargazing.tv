/**
 * TMDB's images: validated file paths, TMDB's fixed list of sizes for each kind of image, and the
 * URLs and `srcset` built from them on TMDB's image origin. An image URL is never taken from a
 * response: it is always built here, from a `file_path` that matched {@link imagePathSchema}.
 * @module
 */

import * as v from 'valibot';
import { TMDB_IMAGE_ORIGIN } from './tmdb-origins.ts';

/**
 * Validates an image's `file_path` as TMDB gives it (`/kqjL17yufvn9OVLyXYpvtyrFfak.jpg`): one
 * path segment of letters, digits, `_` and `-`, with an image extension. Nothing else can reach
 * a URL, so a path can't climb out of the size's directory or carry a query.
 */
export const imagePathSchema = v.pipe(
	v.string(),
	v.regex(/^\/[A-Za-z0-9_-]+\.(?:jpg|jpeg|png|svg|webp)$/),
	v.brand('ImagePath')
);

/** A validated TMDB image file path. */
export type ImagePath = v.InferOutput<typeof imagePathSchema>;

/**
 * TMDB's sizes for each kind of image, smallest first, as its `/configuration` lists them. The
 * list is fixed by TMDB: a size it doesn't list isn't served. `wN` is N pixels wide, `hN` N
 * pixels high, `original` the uploaded file.
 */
export const IMAGE_SIZES = {
	poster: ['w92', 'w154', 'w185', 'w342', 'w500', 'w780', 'original'],
	backdrop: ['w300', 'w780', 'w1280', 'original'],
	logo: ['w45', 'w92', 'w154', 'w185', 'w300', 'w500', 'original'],
	profile: ['w45', 'w185', 'h632', 'original'],
	still: ['w92', 'w185', 'w300', 'original']
} as const;

/** The kinds of image: a poster, a backdrop, a title's logo, a person's photo, an episode's still. */
export type ImageKind = keyof typeof IMAGE_SIZES;

/** The sizes TMDB serves for images of `Kind`. */
export type ImageSize<Kind extends ImageKind> = (typeof IMAGE_SIZES)[Kind][number];

/**
 * The URL of the image at `path`, in `size`.
 *
 * @example
 * imageUrl(path, 'poster', 'w342'); // 'https://image.tmdb.org/t/p/w342/kqjL17yufvn9OVLyXYpvtyrFfak.jpg'
 */
export function imageUrl<Kind extends ImageKind>(
	path: ImagePath,
	kind: Kind,
	size: ImageSize<Kind>
): string {
	return `${TMDB_IMAGE_ORIGIN}/t/p/${size}${path}`;
}

/**
 * A `srcset` offering the image at `path` in every width TMDB serves for its kind, so the browser
 * picks the smallest that fills the slot (given by the `<img>`'s `sizes`). Heights and
 * `original` have no width descriptor and are left out.
 *
 * @example
 * imageSourceSet(path, 'still');
 * // 'https://image.tmdb.org/t/p/w92/….jpg 92w, https://image.tmdb.org/t/p/w185/….jpg 185w, https://image.tmdb.org/t/p/w300/….jpg 300w'
 */
export function imageSourceSet(path: ImagePath, kind: ImageKind): string {
	return IMAGE_SIZES[kind]
		.flatMap((size) => {
			const width = /^w(\d+)$/.exec(size)?.[1];
			return width === undefined ? [] : [`${TMDB_IMAGE_ORIGIN}/t/p/${size}${path} ${width}w`];
		})
		.join(', ');
}
