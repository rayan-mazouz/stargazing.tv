# The catalog: TMDB

`app/src/lib/catalog/` is the one module that talks to TMDB. Nothing else builds a TMDB URL or
reads a TMDB response. It turns TMDB's responses into our own immutable domain types, applies the
rules of what may be shown (nothing unaired, the content filters, specials, anime), and returns
every result as a value. The rules themselves are in `AGENTS.md`, Data; this page explains how the module works
and the choices made.

## Using it

The app creates one `CatalogClient` and shares it:

```ts
const catalog = new CatalogClient({
	apiKey: PUBLIC_TMDB_API_KEY, // from $app/env/public
	timeZone: Intl.DateTimeFormat().resolvedOptions().timeZone,
	clock: systemClock,
	contentFilters: () => settings.contentFilters // read on every call
});
const result = await catalog.movie(id, { fetch, signal });
if (!result.ok) return showError(result.error); // a CatalogError
show(result.value); // a MovieDetails
```

| Method                                    | Returns                   | TMDB request                                  |
| ----------------------------------------- | ------------------------- | --------------------------------------------- |
| `genres(kind, context)`                   | `readonly Genre[]`        | `/genre/{movie,tv}/list` (both for `all`)     |
| `trending(kind, context)`                 | `Page<TitleSummary>`      | `/trending/{movie,tv}/week`                   |
| `discover(query, context)`                | `Page<TitleSummary>`      | `/discover/{movie,tv}` (both for `all`)       |
| `search(query, context)`                  | `Page<SearchResult>`      | `/search/multi` (none for a blank query)      |
| `people(query, context)`                  | `readonly FoundPerson[]`  | `/search/person` (first page)                 |
| `keywords(text, context)`                 | `readonly Keyword[]`      | `/search/keyword` (first page)                |
| `topic(topic, context)`                   | `Page<TitleSummary>`      | `/discover/{movie,tv}` with a topic's filters |
| `movie(id, context, audience?)`           | `MovieDetails`            | `/movie/{id}` with everything appended        |
| `series(id, context, audience?)`          | `SeriesDetails`           | `/tv/{id}` with everything appended           |
| `season(seriesId, number, context, aud?)` | `Season`                  | `/tv/{id}/season/{number}`                    |
| `person(id, context)`                     | `PersonDetails`           | `/person/{id}` with credits and external ids  |
| `collection(id, context)`                 | `readonly TitleSummary[]` | `/collection/{id}`                            |
| `page.next.load(context)`                 | the next `Page` of a list | the next TMDB page of the same list           |

`context` is `{ fetch, signal }`: SvelteKit's `fetch` and the navigation's `AbortSignal` in a
`load` function (SvelteKit gives none, so the app makes one per navigation, see
[The app shell](shell.md)), the global `fetch` and the state class's own signal elsewhere. Every
method returns a `CatalogResult<T>`, `{ ok: true, value } | { ok: false, error }` (the shared
`Result` of `app/src/lib/result.ts`). When the caller's signal aborts, the method returns the
`aborted` error at once: a cancelled request is an expected outcome (the user typed on, or left
the screen), never an exception.

`audience` is `'browsing'` (the default) or `'room'`: a watch-together room's title, seasons and
episodes load whatever the participant's settings (see The rules).

Images are never URLs in the domain types, only validated paths: `imageUrl(path, kind, size)`
and `imageSourceSet(path, kind)` build the URL and the `srcset` on `https://image.tmdb.org`,
with TMDB's fixed sizes per kind (`IMAGE_SIZES`).

## Errors

`CatalogError` is a union on `kind`:

| Kind              | When                                                            | Retry offered |
| ----------------- | --------------------------------------------------------------- | ------------- |
| `aborted`         | The caller's signal aborted: nothing to show                    | no            |
| `network`         | No response: offline, DNS, TLS, connection reset, CORS          | yes           |
| `timeout`         | No complete response within 10 s                                | yes           |
| `notFound`        | TMDB has no such resource (`404`), or the rules hide it         | no            |
| `invalidResponse` | A body that isn't JSON, or that the response's schema refuses   | no            |
| `rateLimited`     | `429`, after the retry, or with a `Retry-After` longer than 5 s | yes           |
| `upstream`        | Any other error status (with the status)                        | for `5xx`     |

`canRetry(error)` says whether the interface offers a retry action.

## The request layer

```
CatalogClient.movie(id)
  └─ TmdbEndpoint.get(request)          one endpoint per kind of response, typed by its schema
       ├─ ResponseCache                 fresh entry? return it
       ├─ SharedRequests                same request in flight? join it
       └─ load
            ├─ fetchAttempt             fetch + JSON, 10 s limit, no credentials, no referrer
            ├─ retryDelay               network, 502, 503, 429? wait, then one more attempt
            ├─ v.safeParse(schema)      invalid? invalidResponse (not cached)
            └─ cache the validated response
  └─ movieDetails(response, rules)      the rules, on every call
```

- **URLs** (`tmdb-request.ts`): a request is a path and parameters, built only by the catalog
  from branded ids and fixed values. The URL adds `api_key` (a query parameter, so no CORS
  preflight) and `language=en-US`, which no request can override. The cache key is the path and
  the parameters sorted by name, without the key.
- **Time limit**: 10 s per attempt (`REQUEST_TIMEOUT_MS`), response and body included.
- **Retry** (`retry-policy.ts`): once, for a network failure, `502`, `503` and `429`, after 1 s,
  or after the `Retry-After` header's wait (seconds, or an IMF-fixdate HTTP date). A wait longer
  than 5 s (`MAXIMUM_RETRY_DELAY_MS`) isn't worth leaving the user on a spinner: the request
  fails as `rateLimited` and the interface offers a retry. A timeout isn't retried: the
  connection that just took 10 s would likely take as long again.
- **Deduplication** (`shared-requests.ts`): two callers asking for the same request share one
  fetch. Each keeps its own signal: an aborting caller gets `aborted` at once, and the shared
  fetch is aborted only when every caller has left.
- **Cache** (`response-cache.ts`): bounded by an entry count, the oldest entry written evicted
  first, each entry expiring after its time to live. It holds the **validated** responses, which
  the schemas have already trimmed to the fields the app shows (credits capped, crew reduced to
  the key jobs), not the raw JSON, so it stays small. Failures are never cached.

### Time to live, by kind

| Endpoint                   | Time to live | Entries | Why                                                                   |
| -------------------------- | ------------ | ------- | --------------------------------------------------------------------- |
| Genre lists                | 24 h         | 2       | They change about once a year                                         |
| Lists (trending, discover) | 15 min       | 100     | Going back and forth reuses them; a session still sees the lists move |
| Search                     | 10 min       | 50      | Editing a query back to an earlier one                                |
| Movies and series          | 1 h          | 30 each | They seldom change; the rules run on every call with the current date |
| Seasons                    | 1 h          | 30      | As above                                                              |
| People                     | 1 h          | 30      | As above                                                              |
| Collections                | 1 h          | 30      | As above                                                              |

Because the rules run on every call, not when a response is cached, a response cached before
midnight is judged by the new day's date.

## Validation

Every response is `unknown` until a Valibot schema validates it. TMDB marks missing values in
several ways (no key, `null`, `""`, an empty date), so `tmdb-fields.ts` defines how fields read:

- **Required fields** (ids, names, a list page's numbers) fail the whole response, as
  `invalidResponse`.
- **Optional fields** (text, images, dates, counts) read a missing, `null`, empty or invalid
  value as absent. One odd field hides one section of a page, never the page.
- **Lists** (results, cast, seasons, episodes, videos) drop an item that fails its schema
  instead of failing the response.

Ids are branded (`TmdbId`, `SeasonNumber`, `EpisodeNumber`, `GenreId`), and so are dates
(`CalendarDate`, `YYYY-MM-DD`), image paths (`ImagePath`, one path segment with an image
extension) and YouTube ids: a value of these types exists only once its schema
accepted it.

## The rules

### Nothing unaired

"Today" is the calendar date in the user's time zone, from the injected `Clock`
(`app/src/lib/clock.ts`), so tests fix it. `aired.ts` holds the rule; every list and page goes
through it.

The app uses no region: TMDB's data (titles, synopses, names) is in English (`language=en-US`)
whatever the app's language, and the rules are the same for every user.

- **A movie's page**: its primary release date (TMDB's `release_date`, its earliest release
  anywhere) must be today or earlier; TMDB's status isn't used, since list items don't carry it. A movie that fails is
  `notFound`, like a missing one, so a direct link to it shows the not-found page.
- **Lists** (trending, discover, search, recommendations, filmographies) judge a movie by the
  same date, which every list item carries, so a list never shows a movie whose page is not found;
  discover also asks TMDB for it (`primary_release_date.lte`). Items without a date are dropped.
- **A series' page**: its first episode has aired. **A season**: its first episode (TMDB's
  `air_date` of the season) has aired; the season of TMDB's latest episode counts its episodes
  only up to its last aired one, since TMDB counts announced episodes too: the latest itself, or
  the one before it when it airs after the user's today (TMDB's day may be ahead). That season is
  hidden when none of its episodes has aired: its latest is after today and is its episode 0 or
  its episode 1. TMDB's season dates are too unreliable to infer an aired episode 0 before that
  episode 1, so a season that has aired only its episode 0 is hidden while TMDB already lists
  episode 1 as the latest and the user's today hasn't reached its date (about a day at most),
  and shows again once episode 1 airs. **Episodes**: only those whose air date has come; a
  season none of whose episodes has aired is `notFound`.

### Content filters

`content-rules.ts`: "Show adult titles" (off by default) and "Show sexually suggestive titles"
(TMDB's `softcore` flag, on by default) apply to every list and to direct links, like the unaired rule: a title TMDB flags
`adult` or `softcore` is dropped from lists, and its page is `notFound`, while the setting hides
it. Discover and search also ask TMDB for adult results (`include_adult`) only while they are
shown; trending takes no such parameter, so the client drops them. An adult performer's page and
search result follow "Show adult titles" too. The client reads the filters on every call
(`contentFilters`), so a change of setting applies to the next call, cached responses included.

### Specials

TMDB's season 0 is returned apart, as `SeriesDetails.specials` (when one of its episodes has
aired and the "Show specials" setting is on), never among `seasons`; the page shows it after the
numbered seasons. While the setting is off, `season(id, 0)` is `notFound`.

### A room's title

A watch-together room's title loads for every participant whatever their settings (a
participant chose it): with `audience` `'room'`, `movie`, `series` and `season` skip the
unaired rule, the content filters and the specials setting, so dates may be missing or later
than today; each episode says whether it has aired (`aired`) and whether the user browsing on
their own sees it (`browsable`). Lists inside the page (recommendations) still follow the rules.

### Anime

A title is an anime when it has TMDB's Animation genre (16) and its "anime" keyword (210024).
Title pages read both from the response (`isAnime`); the Anime lists ask discover for both
(`with_genres=16`, `with_keywords=210024`). Movies and series are separate lists: the Anime page
can show a row of each.

### Trailer

From the title's videos: on YouTube, of type `Trailer`, in English, official ones first, then
TMDB's order. The YouTube id must match `^[A-Za-z0-9_-]{11}$`.

### Other choices

- **Content rating**: the United States' rating, the one TMDB fills most often, for every user:
  a movie's from its releases there (the theatrical release's certification first), a series'
  from its ratings there; none when TMDB has none there.
- **Logo**: the first English logo (TMDB sorts them by votes), else the first without text.
- **Cast and crew**: the cast in billing order, at most 50. The crew keeps the key jobs only
  (directing, series composition, writing, music, photography, editing, producing), each person
  once with all their key jobs, sorted by their highest job, then by episodes worked on, at most 30. A movie's directors and a series' creators come apart.
- **External links**: a person's Instagram, X, Facebook and TikTok; titles have none. TMDB
  gives ids, not URLs: each id is checked against its site's pattern and the URL is built on the
  site's fixed `https:` origin. YouTube channel ids aren't linked: TMDB's field mixes forms that
  don't map to one URL.
- **Recommendations**: the first page TMDB appends to a title, through the rules.
- **Collection**: a movie's page names its collection; its movies (`/collection/{id}`,
  `collection.ts`) load apart, as the row nears the screen, through the rules of every list,
  oldest first. The page hides the row when it holds no other movie.

## Lists and cursors

`list-cursor.ts` hides TMDB's page numbers. A list's first call returns a `Page`: its items and a
`next` cursor (`ListCursor`), opaque, whose `load(context)` returns the next `Page`. The rules
can empty a TMDB page; the cursor then loads the next TMDB page in its place, at most three more
(`MAXIMUM_EXTRA_PAGE_LOADS`), and returns an empty page with a cursor if they are all empty, so
one call stays bounded while the list can still continue. An item a later page repeats (TMDB's
rankings move between requests) is dropped, so every item's key is unique in a list, as keyed
`{#each}` blocks require. Lists end at TMDB's page 500, its last.

Trending movies and series come from TMDB's weekly trending lists, which take no filters: the
rules apply to each page, and drop a few announced titles. Everything else (the Anime lists,
rows by genre, browse with its filters and sorts) comes from discover, which filters on TMDB's
side: release or first air date up to today, genre, year, minimum rating, anime. Sorting by
rating, or a minimum rating, also requires 100 votes (`MINIMUM_VOTES_FOR_RATING`), so a title
two people rated 10 doesn't top the list. A discover list keeps the date it started on for all
its pages.

The All page (`kind: 'all'`) merges the movies' and the series' discover lists into one
(`merged-list.ts`), each title ranked by the value TMDB sorts by (`discoverRank`: popularity,
average rating, or release date). A merged page takes the highest-ranked title of either list
next, and stops when a list's loaded titles run out before its end, since its next title is
unknown until its next page loads; its cursor loads that page first. TMDB's movie and series
genres differ (`all-genres.ts`): the All page offers every movie genre and the series genres no
movie genre stands for; a genre filters each list by its own id where the list has it, by its
series pair otherwise (Action filters series by Action & Adventure; Science Fiction and Fantasy
by Sci-Fi & Fantasy; War by War & Politics), and leaves out the list that has neither (Horror
lists movies only, Reality series only).

## Tests and fixtures

Tests never call TMDB. `app/scripts/record-tmdb-fixtures.ts` (`just record-fixtures`, a private
recipe) records one real response per kind of request, built with the client's own request
functions, into `app/src/lib/catalog/fixtures/recorded/`, each with its request and the day it
was recorded, which the tests use as "today". The recorded titles cover the main cases: an anime
movie released in many countries (Spirited Away), an anime series with a recent second season
(Cyberpunk: Edgerunners) and its first season, a director with credits in front of and behind
the camera, unaired and undated titles (Denis Villeneuve), trending lists with unreleased titles,
a search mixing movies, series and people, a collection whose latest movie isn't out (Dune). Edge cases (missing dates, unaired episodes,
specials, missing images, adult titles, malformed ids and links) are hand-written in the tests.

`fixtures/fake-fetch.ts` serves the fixtures by request and records every URL; timing (the time
limit, the retry's wait, cache expiry) runs on Vitest's fake timers. Expected values are read
from the fixtures by hand, never computed by the code under test. Re-recording changes the
fixtures, and the expected values with them.
