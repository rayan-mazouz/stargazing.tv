# Recommendations

The home page recommends titles from the user's library: "Top movie picks for you" and "Top series
picks for you" after "continue watching" and the watchlist, and up to six "Because you watched"
rows spread among the catalog rows: one after each trending row (movies, series, anime), then one
after every second genre row. Everything is computed on the device, in
`app/src/lib/recommendations/`.

The aim is the user's whole taste, not their latest title: someone who watches Korean dramas,
anime and horror movies sees all three in their picks, each in proportion to how much it counts
for them.

## The signal

TMDB's own recommendations for each title (the first page, aired titles the user's filters show),
which the catalog already returns with a title's details (`details.recommendations`), with the
title's genres, original language and whether it is an anime, and caches for an hour. There is no
other signal and no new service: the library never leaves the device.

**Request cost**: one details request per source, at most 50 (the owner's decision: from much of
what the user watched), when the first recommendation row nears the screen, eight at a time so they never burst past
TMDB's rate limit; every other recommendation list of the same basis waits for those and reuses
them (`SharedSources`: the catalog's cache keeps too few titles to share them on its own), so the
home page costs at most 50 requests for its recommendations, however many rows they fill, and
again only when the sources change or after a failure. Those of "continue watching" and the watchlist are
the requests their rows already make; the others (finished titles of the history) are the same
requests opening those titles' pages sends. TMDB sees those requests and nothing else.

## Sources

`recommendation-sources.ts` picks the titles recommendations start from, at most 50:

- **Viewed titles**: every title with something watched or in "continue watching", ranked from the
  most recently viewed (a title's moment is the latest of its watched entries and its "continue
  watching" place). Each weighs `0.98^rank × engagement`: the recency decay is gentle, so the
  fortieth title still counts 45 % as much as the first, and engagement says how much of it the
  user watched: 0.5 for a title only started, 1 for a watched movie or a series with 4 watched
  episodes or more, in proportion between (a series with one watched episode, 0.625). The 40
  heaviest are taken, so an old series watched through can outweigh a movie started yesterday.
- **Watchlist titles**: then the watchlist titles that aren't sources yet, the last added first,
  weighing `0.5 × 0.98^rank`, filling the places left up to 50 (at least 10): a title the user only
  meant to watch says less than one they watched, but a new user with a watchlist alone still gets
  recommendations.

An empty library has no sources, and the home page shows no recommendation row.

## Tastes

Each loaded source has a **taste**: anime of its kind (`tv:anime`), or its kind, original
language and main genre (TMDB's first: `tv:ko:18` for a Korean drama series, `movie:en:27` for an
English horror movie). A taste weighs the sum of its sources' weights. Tastes are coarse on
purpose: two that should be one (a thriller listed first as action) only split its places, while
one that should be two (Korean and English dramas) would let the larger hide the smaller.

## Top picks

`recommended-titles.ts` makes one list for movies and one for series, from every source's
recommendations of that kind:

1. A source of weight `w` adds `w × (1 − p / (n + 1))` to the title at index `p` (from 0) of its
   `n` recommendations: its first counts fully, its last still counts. A title several sources
   recommend adds up their points, so agreement wins. A title answers the taste of the source that
   gives it the most points (the first, on a tie).
2. The user's genre profile sums each source's weight over its genres. A title's affinity is the
   mean, over its genres, of each genre's share of the profile's highest (0 without genres), and
   its score is multiplied by `1 + 0.5 × affinity`: genres reorder close titles without
   outweighing what several sources agree on.
3. Titles of the history, "continue watching" and the watchlist are left out.
4. Titles are ranked by score, then rating, then the first one listed.
5. **Diversity**: the ranked titles are interleaved across tastes. Each place goes to the taste
   with titles left whose weight divided by `2 × places it has + 1` is the highest (Sainte-Laguë's
   apportionment, which shares seats in proportion to votes), and takes that taste's best title
   left; on a tie, the taste whose next title ranks first. A taste weighing half another gets one
   place for every two of the other, its first by the second place, instead of waiting behind
   every title of the heavier one. At most 300 titles, which the row shows 40 at a time as the
   user reaches its end (`TOP_PICKS_PAGE_SIZE`), from the same ranking, with no further request.

The same library always gives the same lists.

## Because you watched

Each list is one viewed source's recommendations in TMDB's order, without the library's titles,
for a source left with at least 4. The sources are taken across tastes: the heaviest source of
each taste first (the tastes in the order of their heaviest), then the second heaviest of each,
and so on, so the first rows cover as many tastes as the user has. Which source a row follows is
known only once the sources have loaded, so each row is made by its place (the first, the
second, …), at most 6, and no more than there are viewed sources; a row whose place has no source
hides. Its heading names the source once loaded, and says "More like what you watched" before.

## Lists

`RecommendationLists` (a state class, made by the home page) makes each list as a one-page
`PagedList`, loaded as its row nears the screen. The lists of one basis load their sources'
details once, together, and score the same details however long apart they load, so no two
"Because you watched" rows follow the same title. A source the catalog hides is skipped; any other
failure fails the lists waiting for it, each with the usual retry, which loads the sources anew.
The lists are made again only when their basis changes (the sources in their order, or the titles
left out), not on every progress save nor when a source's weight changes as it is watched further
(a row on screen keeps its cards while a video plays in picture-in-picture), and going back to the
home page shows the lists the user left when the basis hasn't changed since.
