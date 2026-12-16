/**
 * The concepts the search knows by name, beyond TMDB's keywords: genres and the moods that mean
 * one ("scary", "funny", "tearjerker"), countries and their people's adjectives ("korean"),
 * languages ("hindi", "tamil"), film industries ("bollywood", "nollywood") and their genres of
 * series ("k drama", "telenovela"), anime. Phrases are normalized (see `query-words`), each
 * listed once. TMDB's genre ids are fixed; series lack some movie genres, for which a keyword
 * stands (see `topic-lists`).
 * @module
 */

import * as v from 'valibot';
import { calendarDateSchema } from '#lib/catalog/calendar-date.ts';
import { genreIdSchema } from '#lib/catalog/ids.ts';
import type { GenreFilter, TopicGenre } from '#lib/catalog/topic-lists.ts';
import type { Concept, NamedConcept } from './concept.ts';

function genre(id: number): GenreFilter {
	return { kind: 'genre', id: v.parse(genreIdSchema, id) };
}

function keyword(id: number): GenreFilter {
	return { kind: 'keyword', id };
}

/** A genre with the same id for movies and series. */
function shared(id: number): TopicGenre {
	return { movie: genre(id), tv: genre(id) };
}

const ACTION: TopicGenre = { movie: genre(28), tv: genre(10759) };
const ADVENTURE: TopicGenre = { movie: genre(12), tv: genre(10759) };
const ANIMATION = shared(16);
const COMEDY = shared(35);
const CRIME = shared(80);
const DOCUMENTARY = shared(99);
const DRAMA = shared(18);
const FAMILY = shared(10751);
const KIDS: TopicGenre = { movie: genre(10751), tv: genre(10762) };
const FANTASY: TopicGenre = { movie: genre(14), tv: genre(10765) };
// TMDB's keywords "historical" (15126), "horror" (315058), "musical" (4344), "romance" (9840)
// and "thriller" (316362) stand for the movie genres series lack.
const HISTORY: TopicGenre = { movie: genre(36), tv: keyword(15126) };
const HORROR: TopicGenre = { movie: genre(27), tv: keyword(315058) };
const MUSIC: TopicGenre = { movie: genre(10402), tv: keyword(4344) };
const MYSTERY = shared(9648);
const ROMANCE: TopicGenre = { movie: genre(10749), tv: keyword(9840) };
const SCIENCE_FICTION: TopicGenre = { movie: genre(878), tv: genre(10765) };
const THRILLER: TopicGenre = { movie: genre(53), tv: keyword(316362) };
const WAR: TopicGenre = { movie: genre(10752), tv: genre(10768) };
const WESTERN = shared(37);
const REALITY: TopicGenre = { tv: genre(10764) };
const TALK: TopicGenre = { tv: genre(10767) };
const SOAP: TopicGenre = { tv: genre(10766) };
const NEWS: TopicGenre = { tv: genre(10763) };

function concept(phrases: readonly string[], meaning: Concept): NamedConcept {
	return { phrases, concept: meaning };
}

function genres(phrases: readonly string[], ...topicGenres: readonly TopicGenre[]): NamedConcept {
	return concept(phrases, { genres: topicGenres });
}

function country(phrases: readonly string[], ...codes: readonly string[]): NamedConcept {
	return concept(phrases, { originCountries: codes });
}

function language(phrases: readonly string[], code: string): NamedConcept {
	return concept(phrases, { originalLanguages: [code] });
}

const NORDIC = ['SE', 'DK', 'NO', 'FI', 'IS'];
const LATIN_AMERICA = ['MX', 'AR', 'CO', 'CL', 'PE', 'BR', 'VE', 'UY'];

/** The concepts the search knows by name. */
export const CURATED_CONCEPTS: readonly NamedConcept[] = [
	genres(['action', 'action packed'], ACTION),
	genres(['adventure', 'adventures'], ADVENTURE),
	genres(['animation', 'animated', 'cartoon', 'cartoons'], ANIMATION),
	genres(
		['comedy', 'comedies', 'funny', 'hilarious', 'comedic', 'humor', 'humour', 'laugh'],
		COMEDY
	),
	genres(['crime', 'criminal', 'criminals'], CRIME),
	genres(['documentary', 'documentaries', 'docuseries', 'docu series'], DOCUMENTARY),
	genres(['drama', 'dramas', 'dramatic'], DRAMA),
	genres(['family', 'family friendly', 'wholesome'], FAMILY),
	genres(['kids', 'children', 'childrens', 'for kids', 'for children'], KIDS),
	genres(['fantasy', 'magic', 'magical'], FANTASY),
	genres(['history', 'historical', 'period drama', 'period piece'], HISTORY),
	genres(['horror', 'scary', 'creepy', 'terrifying', 'frightening', 'spooky'], HORROR),
	genres(['music', 'musical', 'musicals'], MUSIC),
	genres(['mystery', 'mysteries', 'whodunit', 'whodunnit', 'detective'], MYSTERY),
	genres(['romance', 'romantic', 'love story', 'love stories'], ROMANCE),
	genres(['romcom', 'rom com', 'romantic comedy', 'romantic comedies'], ROMANCE, COMEDY),
	genres(['sci fi', 'scifi', 'science fiction', 'sf'], SCIENCE_FICTION),
	genres(['thriller', 'thrillers', 'suspense', 'suspenseful', 'gripping'], THRILLER),
	genres(['war', 'wartime'], WAR),
	genres(['western', 'westerns', 'cowboy', 'cowboys'], WESTERN),
	genres(['sad', 'emotional', 'tearjerker', 'tear jerker', 'heartbreaking', 'moving'], DRAMA),
	// TMDB's keywords "feelgood" (275276), "artificial intelligence (a.i.)" (310), "plot twist"
	// (275311) and "twist ending" (326438), which name these better than any genre.
	concept(['feel good', 'feelgood', 'uplifting', 'heartwarming', 'lighthearted'], {
		keywords: [275276]
	}),
	concept(['ai', 'a i', 'artificial intelligence'], { keywords: [310] }),
	// TMDB's keywords "world war ii" (1956) and "world war i" (2504): numbers defeat the model.
	concept(['world war 2', 'world war ii', 'ww2', 'wwii', 'second world war'], { keywords: [1956] }),
	concept(['world war 1', 'world war i', 'ww1', 'wwi', 'first world war'], { keywords: [2504] }),
	concept(['twist', 'plot twist', 'twist ending', 'mind bending', 'mindbending'], {
		keywords: [275311, 326438]
	}),
	concept(['reality', 'reality show', 'reality shows', 'reality tv'], {
		genres: [REALITY],
		impliedKind: 'tv'
	}),
	concept(['talk show', 'talk shows', 'late night'], { genres: [TALK], impliedKind: 'tv' }),
	concept(['soap', 'soaps', 'soap opera', 'soap operas'], { genres: [SOAP], impliedKind: 'tv' }),
	concept(['news'], { genres: [NEWS], impliedKind: 'tv' }),
	concept(['sitcom', 'sitcoms'], { genres: [COMEDY], impliedKind: 'tv' }),
	concept(['anime'], { anime: true }),
	concept(['donghua'], { genres: [ANIMATION], originCountries: ['CN'] }),
	concept(['classic', 'classics', 'old'], {
		released: { until: v.parse(calendarDateSchema, '1989-12-31') }
	}),

	concept(['k drama', 'kdrama', 'k dramas', 'kdramas'], {
		originCountries: ['KR'],
		genres: [DRAMA],
		impliedKind: 'tv'
	}),
	concept(['j drama', 'jdrama', 'j dramas', 'jdramas'], {
		originCountries: ['JP'],
		genres: [DRAMA],
		impliedKind: 'tv'
	}),
	concept(['c drama', 'cdrama', 'c dramas', 'cdramas'], {
		originCountries: ['CN', 'TW', 'HK'],
		genres: [DRAMA],
		impliedKind: 'tv'
	}),
	concept(['j horror', 'jhorror'], { originCountries: ['JP'], genres: [HORROR] }),
	concept(['k horror', 'khorror'], { originCountries: ['KR'], genres: [HORROR] }),
	concept(['dizi', 'dizis'], { originCountries: ['TR'], genres: [DRAMA], impliedKind: 'tv' }),
	concept(['telenovela', 'telenovelas', 'novela', 'novelas'], {
		originalLanguages: ['es', 'pt'],
		genres: [DRAMA],
		impliedKind: 'tv'
	}),
	concept(['nordic noir', 'scandi noir', 'scandinavian noir'], {
		originCountries: NORDIC,
		genres: [CRIME]
	}),
	concept(['bollywood'], { originalLanguages: ['hi'], impliedKind: 'movie' }),
	concept(['tollywood'], { originalLanguages: ['te'], impliedKind: 'movie' }),
	concept(['kollywood'], { originalLanguages: ['ta'], impliedKind: 'movie' }),
	concept(['mollywood'], { originalLanguages: ['ml'], impliedKind: 'movie' }),
	concept(['sandalwood'], { originalLanguages: ['kn'], impliedKind: 'movie' }),
	concept(['nollywood'], { originCountries: ['NG'], impliedKind: 'movie' }),
	concept(['lollywood'], { originCountries: ['PK'], impliedKind: 'movie' }),
	concept(['hollywood'], { originCountries: ['US'], impliedKind: 'movie' }),

	country(['korean', 'korea', 'south korea', 'south korean'], 'KR'),
	country(['japanese', 'japan'], 'JP'),
	country(['chinese', 'china'], 'CN'),
	country(['hong kong'], 'HK'),
	country(['taiwanese', 'taiwan'], 'TW'),
	country(['indian', 'india'], 'IN'),
	country(['thai', 'thailand'], 'TH'),
	country(['filipino', 'philippines', 'pinoy'], 'PH'),
	country(['indonesian', 'indonesia'], 'ID'),
	country(['vietnamese', 'vietnam'], 'VN'),
	country(['malaysian', 'malaysia'], 'MY'),
	country(['pakistani', 'pakistan'], 'PK'),
	country(['bangladeshi', 'bangladesh'], 'BD'),
	country(['turkish', 'turkey', 'turkiye'], 'TR'),
	country(['iranian', 'iran'], 'IR'),
	country(['israeli', 'israel'], 'IL'),
	country(['egyptian', 'egypt'], 'EG'),
	country(['nigerian', 'nigeria'], 'NG'),
	country(['south african', 'south africa'], 'ZA'),
	country(['french', 'france'], 'FR'),
	country(['spanish', 'spain'], 'ES'),
	country(['italian', 'italy'], 'IT'),
	country(['german', 'germany'], 'DE'),
	country(['british', 'britain', 'uk', 'united kingdom', 'england', 'scottish', 'scotland'], 'GB'),
	country(['irish', 'ireland'], 'IE'),
	country(['american', 'america', 'usa', 'united states'], 'US'),
	country(['canadian', 'canada'], 'CA'),
	country(['australian', 'australia', 'aussie'], 'AU'),
	country(['new zealand'], 'NZ'),
	country(['mexican', 'mexico'], 'MX'),
	country(['brazilian', 'brazil'], 'BR'),
	country(['argentinian', 'argentine', 'argentina'], 'AR'),
	country(['colombian', 'colombia'], 'CO'),
	country(['chilean', 'chile'], 'CL'),
	country(['swedish', 'sweden'], 'SE'),
	country(['danish', 'denmark'], 'DK'),
	country(['norwegian', 'norway'], 'NO'),
	country(['finnish', 'finland'], 'FI'),
	country(['icelandic', 'iceland'], 'IS'),
	country(['dutch', 'netherlands', 'holland'], 'NL'),
	country(['belgian', 'belgium'], 'BE'),
	country(['polish', 'poland'], 'PL'),
	country(['russian', 'russia'], 'RU'),
	country(['ukrainian', 'ukraine'], 'UA'),
	country(['portuguese', 'portugal'], 'PT'),
	country(['greek', 'greece'], 'GR'),
	country(['scandinavian', 'nordic'], ...NORDIC),
	country(['latin american', 'latino', 'latin america'], ...LATIN_AMERICA),

	language(['hindi'], 'hi'),
	language(['tamil'], 'ta'),
	language(['telugu'], 'te'),
	language(['malayalam'], 'ml'),
	language(['kannada'], 'kn'),
	language(['bengali', 'bangla'], 'bn'),
	language(['marathi'], 'mr'),
	language(['punjabi'], 'pa'),
	language(['urdu'], 'ur'),
	language(['gujarati'], 'gu'),
	language(['tagalog'], 'tl'),
	language(['cantonese'], 'cn'),
	language(['mandarin'], 'zh'),
	language(['arabic'], 'ar'),
	language(['persian', 'farsi'], 'fa'),
	language(['hebrew'], 'he')
];
