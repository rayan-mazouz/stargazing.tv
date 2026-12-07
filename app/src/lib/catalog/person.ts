/**
 * A person's page: the schema of TMDB's `/person/{id}` with their combined credits (movies and
 * series, in front of and behind the camera) and external ids appended, mapped to
 * {@link PersonDetails}. Their titles go through the same rules as every list (aired titles only,
 * the content filters), each title once with all the person's roles on it, newest first. An
 * adult performer's page is shown only with "Show adult titles" on.
 * @module
 */

import * as v from 'valibot';
import { failure, success } from '#lib/result.ts';
import type { CalendarDate } from './calendar-date.ts';
import type { CatalogResult } from './catalog-error.ts';
import type { CatalogRules } from './content-rules.ts';
import { externalIdsSchema, personLinks, type ExternalLink } from './external-links.ts';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import {
	movieItemEntries,
	movieSummary,
	nameField,
	seriesItemEntries,
	seriesSummary,
	type TitleSummary
} from './title-summary.ts';
import {
	flagField,
	listOf,
	optionalDateField,
	optionalImageField,
	optionalTextField
} from './tmdb-fields.ts';
import type { TmdbRequest } from './tmdb-request.ts';

/** A title a person worked on, with their roles on it. */
export interface PersonCredit {
	readonly title: TitleSummary;
	/** The characters they played and the jobs they held, in TMDB's order, each once. */
	readonly roles: readonly string[];
}

/** Everything the page of a person shows. */
export interface PersonDetails {
	readonly id: TmdbId;
	readonly name: string;
	readonly biography?: string | undefined;
	readonly profilePath?: ImagePath | undefined;
	readonly birthday?: CalendarDate | undefined;
	readonly deathday?: CalendarDate | undefined;
	readonly placeOfBirth?: string | undefined;
	/** What they are known for: `Acting`, `Directing`, `Writing`, … */
	readonly knownForDepartment?: string | undefined;
	/** Their IMDb page and public profiles. */
	readonly links: readonly ExternalLink[];
	/** Their aired titles, newest first. */
	readonly credits: readonly PersonCredit[];
}

/** The request for a person's page, with their credits and external ids appended. */
export function personRequest(id: TmdbId): TmdbRequest {
	return {
		path: `/person/${String(id)}`,
		parameters: { append_to_response: 'combined_credits,external_ids' }
	};
}

const roleEntries = { character: optionalTextField, job: optionalTextField };

const creditSchema = v.variant('media_type', [
	v.object({ ...movieItemEntries, ...roleEntries, media_type: v.literal('movie') }),
	v.object({ ...seriesItemEntries, ...roleEntries, media_type: v.literal('tv') })
]);

/** Validates TMDB's response to {@link personRequest}. */
export const personSchema = v.object({
	id: tmdbIdSchema,
	name: nameField,
	biography: optionalTextField,
	profile_path: optionalImageField,
	birthday: optionalDateField,
	deathday: optionalDateField,
	place_of_birth: optionalTextField,
	known_for_department: optionalTextField,
	adult: flagField,
	combined_credits: v.fallback(
		v.object({ cast: listOf(creditSchema), crew: listOf(creditSchema) }),
		{ cast: [], crew: [] }
	),
	external_ids: v.fallback(v.optional(externalIdsSchema), undefined)
});

/** A person's page as TMDB gives it, validated. */
export type PersonResponse = v.InferOutput<typeof personSchema>;

type CreditResponse = PersonResponse['combined_credits']['cast'][number];

function creditSummary(credit: CreditResponse, rules: CatalogRules): TitleSummary | undefined {
	return credit.media_type === 'movie' ? movieSummary(credit, rules) : seriesSummary(credit, rules);
}

function newestFirst(first: CalendarDate, second: CalendarDate): number {
	if (first === second) return 0;
	return first > second ? -1 : 1;
}

/** Each aired title once, with every role the person had on it, newest first. */
function personCredits(
	credits: readonly CreditResponse[],
	rules: CatalogRules
): readonly PersonCredit[] {
	const byTitle = new Map<string, { title: TitleSummary; roles: Set<string> }>();
	for (const credit of credits) {
		const title = creditSummary(credit, rules);
		if (title === undefined) continue;
		const key = `${title.kind}:${String(title.id)}`;
		const entry = byTitle.get(key) ?? { title, roles: new Set<string>() };
		byTitle.set(key, entry);
		const role = credit.character ?? credit.job;
		if (role !== undefined) entry.roles.add(role);
	}
	return [...byTitle.values()]
		.map(({ title, roles }) => ({ title, roles: [...roles] }))
		.sort((first, second) => newestFirst(first.title.releaseDate, second.title.releaseDate));
}

/** The person's page under `rules`, or `notFound` for an adult performer's page they hide. */
export function personDetails(
	person: PersonResponse,
	rules: CatalogRules
): CatalogResult<PersonDetails> {
	if (person.adult && !rules.filters.showAdult) return failure({ kind: 'notFound' });
	return success({
		id: person.id,
		name: person.name,
		biography: person.biography,
		profilePath: person.profile_path,
		birthday: person.birthday,
		deathday: person.deathday,
		placeOfBirth: person.place_of_birth,
		knownForDepartment: person.known_for_department,
		links: personLinks(person.external_ids),
		credits: personCredits(
			[...person.combined_credits.cast, ...person.combined_credits.crew],
			rules
		)
	});
}
