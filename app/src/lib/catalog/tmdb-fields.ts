/**
 * Schemas of the fields TMDB's responses share, and how the catalog tolerates their gaps. TMDB
 * marks a missing value in several ways (no key, `null`, an empty string, an empty date): an
 * optional field reads all of them, and any value our schema refuses, as absent, so one odd field
 * hides one section instead of failing the page. An item of a list that fails its schema is
 * dropped from the list; only a response whose required fields fail is invalid.
 * @module
 */

import * as v from 'valibot';
import { calendarDateSchema } from './calendar-date.ts';
import { imagePathSchema } from './images.ts';

/** Text TMDB may leave out, as `null` or as an empty string: all read as absent. */
export const optionalTextField = v.fallback(
	v.pipe(
		v.nullish(v.string()),
		v.transform((text) => {
			const trimmed = text?.trim();
			return trimmed === undefined || trimmed === '' ? undefined : trimmed;
		})
	),
	undefined
);

/** An image path that may be missing or `null`; an invalid one reads as missing. */
export const optionalImageField = v.fallback(
	v.pipe(
		v.nullish(imagePathSchema),
		v.transform((path) => path ?? undefined)
	),
	undefined
);

/** A calendar date that may be missing, `null` or empty; an invalid one reads as missing. */
export const optionalDateField = v.fallback(
	v.pipe(
		v.nullish(calendarDateSchema),
		v.transform((date) => date ?? undefined)
	),
	undefined
);

/** A non-negative number that may be missing; anything else reads as missing. */
export const optionalCountField = v.fallback(
	v.pipe(
		v.nullish(v.pipe(v.number(), v.minValue(0))),
		v.transform((count) => count ?? undefined)
	),
	undefined
);

/**
 * An ISO 639-1 language code (`ko`, `ja`) that may be missing; anything else, TMDB's `xx` for no
 * language included, reads as missing.
 */
export const optionalLanguageField = v.fallback(
	v.pipe(
		v.nullish(v.pipe(v.string(), v.regex(/^[a-z]{2}$/u), v.notValue('xx'))),
		v.transform((language) => language ?? undefined)
	),
	undefined
);

/** A boolean that may be missing; anything else reads as `false`. */
export const flagField = v.fallback(v.boolean(), false);

/** An ISO 3166-1 country code, as TMDB's `origin_country` lists them ("KR"). */
export const countryCodeField = v.pipe(v.string(), v.regex(/^[A-Z]{2}$/));

/**
 * A list of `items`, where an item that fails `itemSchema` is dropped instead of failing the
 * whole response; a missing or non-array list reads as empty.
 */
export function listOf<ItemSchema extends v.GenericSchema>(
	itemSchema: ItemSchema
): v.SchemaWithFallback<
	v.SchemaWithPipe<
		readonly [
			v.ArraySchema<v.UnknownSchema, undefined>,
			v.TransformAction<unknown[], v.InferOutput<ItemSchema>[]>
		]
	>,
	readonly []
> {
	return v.fallback(
		v.pipe(
			v.array(v.unknown()),
			v.transform((items) =>
				items.flatMap((item) => {
					const parsed = v.safeParse(itemSchema, item);
					return parsed.success ? [parsed.output] : [];
				})
			)
		),
		[]
	);
}

/** Validates the frame of one of TMDB's paged lists, with `itemSchema` for its results. */
export function pageOf<ItemSchema extends v.GenericSchema>(
	itemSchema: ItemSchema
): v.ObjectSchema<
	{
		readonly page: v.SchemaWithPipe<
			readonly [v.NumberSchema<undefined>, v.SafeIntegerAction<number, undefined>]
		>;
		readonly total_pages: v.SchemaWithPipe<
			readonly [v.NumberSchema<undefined>, v.SafeIntegerAction<number, undefined>]
		>;
		readonly results: ReturnType<typeof listOf<ItemSchema>>;
	},
	undefined
> {
	return v.object({
		page: v.pipe(v.number(), v.safeInteger()),
		total_pages: v.pipe(v.number(), v.safeInteger()),
		results: listOf(itemSchema)
	});
}
