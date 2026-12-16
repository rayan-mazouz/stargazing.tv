/**
 * A title's cast and crew: the schemas of a movie's `credits` and a series' `aggregate_credits`
 * (every season's together), mapped to {@link Credits}. The cast keeps TMDB's billing order; the
 * crew keeps only the key jobs (directing, writing, music, photography, editing, producing),
 * grouped by person. Both are capped, so a title with thousands of credits stays small in memory
 * and on screen. Every person links to their person page by id.
 * @module
 */

import * as v from 'valibot';
import { tmdbIdSchema, type TmdbId } from './ids.ts';
import type { ImagePath } from './images.ts';
import { nameField } from './title-summary.ts';
import {
	listOf,
	optionalCountField,
	optionalImageField,
	optionalTextField
} from './tmdb-fields.ts';

/** The most cast members a title keeps. */
export const CAST_LIMIT = 50;

/** The most crew members a title keeps. */
export const CREW_LIMIT = 30;

/** The crew jobs a title shows, in the order they are listed. */
export const KEY_CREW_JOBS: readonly string[] = [
	'Director',
	'Series Composition',
	'Screenplay',
	'Writer',
	'Story',
	'Novel',
	'Original Music Composer',
	'Director of Photography',
	'Editor',
	'Producer'
];

/** A person a title names (a director, a creator), linking to their page. */
export interface PersonReference {
	readonly id: TmdbId;
	readonly name: string;
	readonly profilePath?: ImagePath | undefined;
}

/** A cast member: who they play. */
export interface CastCredit extends PersonReference {
	/** The characters they play; a series' cast member may play several. */
	readonly characters: readonly string[];
	/** In how many episodes they appear, for a series. */
	readonly episodeCount?: number | undefined;
}

/** A crew member: their key jobs on the title. */
export interface CrewCredit extends PersonReference {
	/** Their jobs, in {@link KEY_CREW_JOBS}' order. */
	readonly jobs: readonly string[];
	/** On how many episodes they worked, for a series. */
	readonly episodeCount?: number | undefined;
}

/** A title's cast and key crew. */
export interface Credits {
	readonly cast: readonly CastCredit[];
	readonly crew: readonly CrewCredit[];
}

const personEntries = { id: tmdbIdSchema, name: nameField, profile_path: optionalImageField };

/** Validates a person a title names: an id, a name, maybe a photo. */
export const personReferenceSchema = v.pipe(
	v.object(personEntries),
	v.transform((person): PersonReference => ({
		id: person.id,
		name: person.name,
		profilePath: person.profile_path
	}))
);

const orderField = v.fallback(v.pipe(v.number(), v.safeInteger()), Number.MAX_SAFE_INTEGER);

interface CrewEntry {
	readonly person: PersonReference;
	readonly jobs: readonly string[];
	readonly episodeCount?: number | undefined;
}

function jobRank(job: string): number {
	const index = KEY_CREW_JOBS.indexOf(job);
	return index === -1 ? KEY_CREW_JOBS.length : index;
}

/**
 * The key crew: each person once (TMDB lists a person once per department), with their key jobs
 * and the most episodes any of their entries counts, the persons sorted by their highest job,
 * then by episodes, then in TMDB's order, capped at {@link CREW_LIMIT}.
 */
function keyCrew(entries: readonly CrewEntry[]): readonly CrewCredit[] {
	const byPerson = new Map<
		TmdbId,
		{ person: PersonReference; jobs: Set<string>; episodeCount: number | undefined; index: number }
	>();
	for (const [index, entry] of entries.entries()) {
		const jobs = entry.jobs.filter((job) => KEY_CREW_JOBS.includes(job));
		if (jobs.length === 0) continue;
		const known = byPerson.get(entry.person.id);
		if (known === undefined) {
			byPerson.set(entry.person.id, {
				person: entry.person,
				jobs: new Set(jobs),
				episodeCount: entry.episodeCount,
				index
			});
			continue;
		}
		for (const job of jobs) known.jobs.add(job);
		known.episodeCount = Math.max(known.episodeCount ?? 0, entry.episodeCount ?? 0);
	}
	return [...byPerson.values()]
		.map(({ person, jobs, episodeCount, index }) => ({
			credit: {
				...person,
				jobs: [...jobs].sort((first, second) => jobRank(first) - jobRank(second)),
				episodeCount
			},
			index
		}))
		.sort(
			(first, second) =>
				jobRank(first.credit.jobs[0] ?? '') - jobRank(second.credit.jobs[0] ?? '') ||
				(second.credit.episodeCount ?? 0) - (first.credit.episodeCount ?? 0) ||
				first.index - second.index
		)
		.slice(0, CREW_LIMIT)
		.map(({ credit }) => credit);
}

/** The first `limit` of `entries` in billing order, TMDB's order on a tie. */
function inBillingOrder<Entry extends { readonly order: number }>(
	entries: readonly Entry[],
	limit = CAST_LIMIT
): readonly Entry[] {
	return entries
		.map((entry, index) => ({ entry, index }))
		.sort((first, second) => first.entry.order - second.entry.order || first.index - second.index)
		.slice(0, limit)
		.map(({ entry }) => entry);
}

const movieCastSchema = v.object({
	...personEntries,
	character: optionalTextField,
	order: orderField
});

const movieCrewSchema = v.object({ ...personEntries, job: v.string() });

/**
 * A movie's cast in billing order, each person once: TMDB lists an actor once per character
 * (Mike Myers three times in Austin Powers in Goldmember), so a person keeps their first billing
 * and all their characters. A series' aggregate credits list each person once already.
 */
function movieCast(entries: readonly v.InferOutput<typeof movieCastSchema>[]): CastCredit[] {
	const byPerson = new Map<TmdbId, CastCredit>();
	for (const member of inBillingOrder(entries, entries.length)) {
		const characters = member.character === undefined ? [] : [member.character];
		const known = byPerson.get(member.id);
		byPerson.set(
			member.id,
			known === undefined
				? { id: member.id, name: member.name, profilePath: member.profile_path, characters }
				: { ...known, characters: [...known.characters, ...characters] }
		);
	}
	return [...byPerson.values()].slice(0, CAST_LIMIT);
}

/** Validates a movie's `credits` into its {@link Credits} and its directors. */
export const movieCreditsSchema = v.pipe(
	v.object({ cast: listOf(movieCastSchema), crew: listOf(movieCrewSchema) }),
	v.transform((credits): Credits & { readonly directors: readonly PersonReference[] } => {
		const crew = credits.crew.map((member) => ({
			person: { id: member.id, name: member.name, profilePath: member.profile_path },
			jobs: [member.job]
		}));
		return {
			cast: movieCast(credits.cast),
			crew: keyCrew(crew),
			directors: [
				...new Map(
					crew
						.filter((member) => member.jobs.includes('Director'))
						.map((member) => [member.person.id, member.person])
				).values()
			]
		};
	})
);

const roleSchema = v.object({ character: optionalTextField });

const jobSchema = v.object({ job: v.string() });

const seriesCastSchema = v.object({
	...personEntries,
	roles: listOf(roleSchema),
	total_episode_count: optionalCountField,
	order: orderField
});

const seriesCrewSchema = v.object({
	...personEntries,
	jobs: listOf(jobSchema),
	total_episode_count: optionalCountField
});

/** Validates a series' `aggregate_credits` (the credits of all its seasons) into {@link Credits}. */
export const seriesCreditsSchema = v.pipe(
	v.object({ cast: listOf(seriesCastSchema), crew: listOf(seriesCrewSchema) }),
	v.transform((credits): Credits => ({
		cast: inBillingOrder(credits.cast).map((member) => ({
			id: member.id,
			name: member.name,
			profilePath: member.profile_path,
			characters: member.roles.flatMap((role) =>
				role.character === undefined ? [] : [role.character]
			),
			episodeCount: member.total_episode_count
		})),
		crew: keyCrew(
			credits.crew.map((member) => ({
				person: { id: member.id, name: member.name, profilePath: member.profile_path },
				jobs: member.jobs.map((job) => job.job),
				episodeCount: member.total_episode_count
			}))
		)
	}))
);
