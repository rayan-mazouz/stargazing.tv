# Recommendations

The home page recommends titles from the user's library: "Top picks for you" after "continue
watching" and the watchlist, and "Because you watched" the two titles viewed most recently, one
after trending movies and one after the anime row. Everything is computed on the device, in
`app/src/lib/recommendations/`.

## The signal

TMDB's own recommendations for each title (the first page, aired titles the user's filters show),
which the catalog already returns with a title's details (`details.recommendations`) and caches
for an hour. There is no other signal and no new service: the library never leaves the device. TMDB
sees requests for the details of the source titles: those of "continue watching" and the watchlist,
which their rows already make (the catalog shares identical requests), and up to six titles of the
history no other row loads (a finished movie or series), at most once an hour each, when the
recommendation rows near the screen. They are the same requests opening those titles' pages sends.

## Sources

`recommendation-sources.ts` picks the titles recommendations start from:

- **Viewed titles**: those with something watched or in "continue watching", the most recently
  viewed first (a title's moment is the latest of its watched entries and its "continue watching"
  place), at most 6, weighing `0.85^rank` (1, 0.85, 0.72, …): taste shows in recent viewing, and
  each source costs one details request.
- **Watchlist titles**: then up to 3 watchlist titles that aren't sources yet, the last added
  first, weighing `0.5 × 0.85^rank`: a title the user only meant to watch says less than one they
  watched.

An empty library has no sources, and the home page shows no recommendation row.

## Top picks

`recommended-titles.ts` scores every title the sources recommend:

1. A source of weight `w` adds `w × (1 − p / (n + 1))` to the title at index `p` (from 0) of its
   `n` recommendations: its first counts fully, its last still counts. A title several sources
   recommend adds up their points, so agreement wins.
2. The user's genre profile sums each source's weight over its genres. A title's affinity is the
   mean, over its genres, of each genre's share of the profile's highest (0 without genres), and
   its score is multiplied by `1 + 0.5 × affinity`: genres reorder close titles without
   outweighing what several sources agree on.
3. Titles of the history, "continue watching" and the watchlist are left out.
4. The highest score first, then the highest rating, then the first one listed; at most 40.

The same library always gives the same list.

## Because you watched

For each of the two most recent viewed sources, its recommendations in TMDB's order, without the
library's titles; shown only when at least 4 remain. Its heading names the source once its details
have loaded, and says "More like what you watched" before.

## Lists

`RecommendationLists` (a state class, made by the home page) makes each list as a one-page
`PagedList`, loaded as its row nears the screen. A source the catalog hides is skipped; any other
failure fails the list, with the usual retry. The lists are made again only when their basis
changes (the sources, or the titles left out), not on every progress save, and going back to the
home page shows the lists the user left when the basis hasn't changed since.
