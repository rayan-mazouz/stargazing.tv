/**
 * Tests of topic lists: the discover request of each kind, keyword groups and genre stand-ins,
 * periods within today, people for movies only, and the kinds a topic can list.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { date, genreId, tmdbId } from './fixtures/values.ts';
import { topicKinds, topicRequest, type TitleTopic, type TopicGenre } from './topic-lists.ts';

const content = { today: date('2026-12-16'), includeAdult: false };

const HORROR: TopicGenre = {
	movie: { kind: 'genre', id: genreId(27) },
	tv: { kind: 'keyword', id: 315058 }
};
const REALITY: TopicGenre = { tv: { kind: 'genre', id: genreId(10764) } };

function topic(parts: Partial<TitleTopic>): TitleTopic {
	return {
		kinds: ['movie', 'tv'],
		anime: false,
		genres: [],
		keywordGroups: [],
		originCountries: [],
		originalLanguages: [],
		people: [],
		sort: 'popularity',
		...parts
	};
}

describe('topicRequest', () => {
	it('asks for Korean drama series', () => {
		const kDrama = topic({
			originCountries: ['KR'],
			genres: [{ tv: { kind: 'genre', id: genreId(18) } }]
		});
		expect(topicRequest('tv', kDrama, content, 2)).toEqual({
			path: '/discover/tv',
			parameters: {
				include_adult: 'false',
				sort_by: 'popularity.desc',
				page: '2',
				'first_air_date.lte': '2026-12-16',
				'vote_count.gte': '20',
				include_null_first_air_dates: 'false',
				with_genres: '18',
				with_origin_country: 'KR'
			}
		});
	});

	it('joins keyword groups with AND, a group’s keywords with OR, and a stand-in genre as a group', () => {
		const spaceHorror = topic({ genres: [HORROR], keywordGroups: [[9882, 3801], [12377]] });
		expect(topicRequest('tv', spaceHorror, content, 1).parameters).toMatchObject({
			with_keywords: '9882|3801,12377,315058'
		});
		expect(topicRequest('movie', spaceHorror, content, 1).parameters).toMatchObject({
			with_genres: '27',
			with_keywords: '9882|3801,12377'
		});
	});

	it('keeps a period within today, sorts by rating with more votes, and lists anime', () => {
		const request = topicRequest(
			'movie',
			topic({
				anime: true,
				sort: 'rating',
				released: { from: date('2020-01-01'), until: date('2029-12-31') },
				people: [tmdbId(500)],
				originalLanguages: ['hi', 'ta']
			}),
			content,
			1
		);
		expect(request.parameters).toEqual({
			include_adult: 'false',
			sort_by: 'vote_average.desc',
			page: '1',
			'primary_release_date.lte': '2026-12-16',
			'primary_release_date.gte': '2020-01-01',
			'vote_count.gte': '100',
			include_video: 'false',
			with_genres: '16',
			with_keywords: '210024',
			with_original_language: 'hi|ta',
			with_people: '500'
		});
	});
});

describe('topicKinds', () => {
	it('lists movies only with people, and leaves out a kind a genre lacks', () => {
		expect(topicKinds(topic({ people: [tmdbId(500)] }))).toEqual(['movie']);
		expect(topicKinds(topic({ genres: [REALITY] }))).toEqual(['tv']);
		expect(topicKinds(topic({ genres: [REALITY], people: [tmdbId(500)] }))).toEqual([]);
		expect(topicKinds(topic({ genres: [HORROR] }))).toEqual(['movie', 'tv']);
	});
});
