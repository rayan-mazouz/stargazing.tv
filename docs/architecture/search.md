# Search

A query is a name or a description, as on Netflix: "k drama", "bollywood", "space movie",
"train", "90s action with Tom Cruise", "movies like Inception". The device reads it; TMDB lists
the titles. Nothing new leaves the device: TMDB sees the same kind of requests browse sends.

## Reading a query

`app/src/lib/search/understanding/`, pure code run on every search:

1. **Words** (`query-words`): lowercase, no accents, apostrophes or punctuation. A word and its
   plural compare by one key (`wordKey`: "movies" and "movie", "comedies" and "comedy").
2. **Like** (`query-rules`): "like X" or "similar to X" names a title whose recommendations come
   first in the results.
3. **Rule words** (`query-rules`): kinds ("movies", "tv shows"), orders ("best": by rating;
   "new": by date), periods ("80s", "1990s", "eighties"; a year only beside other words, since
   "1917" alone is a title), and joining words ("a", "about", "with", "by"). Rule words split the
   rest into runs. A phrase named as a concept keeps its rule words ("new zealand", "talk show").
4. **Concepts** (`concept-index`): each run is covered by its longest phrases that name a concept,
   by name first (plurals aside), then by meaning with the embedding model below: one word needs a
   similarity of 0.75 ("dogs" → "dog" 0.91, "undead" → "zombie"), a phrase of several words 0.85
   and only to a concept of as many words or more, so no word of it is lost ("dark knight" isn't
   "knight"). The concepts are the curated ones (`curated-concepts`: genres and moods, countries,
   languages, film industries such as Bollywood, the regional dramas such as k drama, anime) and
   TMDB's common keywords (`keywords.json`). A keyword brings its near neighbours of as many words
   or more ("space": "outer space"), any of which a title may carry.
5. **Unplaced phrases** go to TMDB (`search-titles`), at most three: a person (the most popular
   whose name holds its words, when well known, popularity 3 or more: "nolan" is Christopher
   Nolan, "keanu" Keanu Reeves; else one of that exact name), else the keyword of that name with
   those holding its words and one more ("submarines": "submarine", "nuclear submarine").

Thresholds were set by running a few hundred real queries against the model; they are named
constants with tests.

## The results

The reading becomes a **topic** (`reading-topic`, then `topic-lists` in the catalog): TMDB's
discover filtered by genres (AND), keyword groups (AND between phrases, OR within one), countries
and languages (OR), people (movies only: discover ignores people for series), the period and the
order, with at least 20 votes so the thousands of unseen titles TMDB tags in bulk stay out. Series
lack some movie genres; TMDB's keywords stand in (Horror: "horror"; Romance: "romance"). The kinds
listed are the query's ("movies"), else its concepts' ("k drama": series), else both.

The page interleaves up to three lists, one title from each in turn, each title once
(`positionRanked` and `mergedFirstPageOf` in `merged-list`):

1. **Like**: the named title, then TMDB's recommendations for it.
2. **Name matches**: TMDB's search by name. When the device reads the whole query as a
   description, only titles with 50 votes or more, exact names and people whose name holds the
   query's words stay, and only its first page: TMDB's name search for "k drama" finds obscure
   titles named so.
3. **Topic**: the titles about the topic, most popular first.

A query with a phrase nobody places has no topic: it is most likely a name, and searched by name
alone. So is a query whose phrases TMDB can't be asked about (offline, an error): search falls
back to the name search rather than failing. A phrase TMDB placed doesn't make the query a
description either: "dune" is also a keyword, and every name match stays.

## The search field and the page

The search field (`SearchField`) is in the header, on every page but the player's (the navigation
is in a sidebar beside it, see [the shell](shell.md)), and always searches movies, series, anime and people together. Its results follow the
query after a short pause; the keyboard's search key (a TV's on-screen keyboard included) and the
search button inside the field's right end search at once and move the focus to that button, which closes
an on-screen keyboard and leaves a remote's focus one press above the results. The first search
from another page opens the search page as a new history entry, so Back returns to that page.

The search page splits the results into sections by category (`search-categories`): movies,
series, anime and people, each in the results' order, the sections in the order their first
result comes, so the category of the best match leads. Search results carry no keywords, so the
Anime section's rule (Animation and the "anime" keyword, see `catalog.md`) can't apply: among
results, an anime is an animated title made in Japanese, a movie or a series. More results load as
the user reaches the end of the page, each joining its section.

## Cost on a cheap device

Everything loads on demand: the understanding's code, the model and the keyword list load when the
search field first takes the focus (`SearchUnderstanding`), not with the app. Parsing them takes
about 40 ms on a desktop, and the first match by meaning computes the vectors of the ~3,000 concept
phrases (about 25 ms). Each phrase matched by meaning then scores against all of them, so a query
matches at most 16 phrases by meaning (`MAXIMUM_PHRASES_BY_MEANING`), single words first, and the
rest by name. A phrase TMDB places costs two requests: `/search/person` and `/search/keyword`,
first pages only, at most three phrases a query.

If the code can't load, search goes by name alone, and tries again on the next search. If the
model or the keyword list can't load, the index keeps the curated concepts alone, by name.

## The embedding model

Search understanding matches the words of a query to concepts (genres, moods, countries, TMDB
keywords) by the similarity of their vectors. The vectors come from **static word embeddings**:
Model2Vec's [`minishlab/potion-base-4M`](https://huggingface.co/minishlab/potion-base-4M) (MIT
licence), distilled from `BAAI/bge-base-en-v1.5`, with its 29,528-token WordPiece vocabulary and
128 values per token. A text's vector is the mean of its tokens' rows, scaled to unit length, and
two texts' similarity is the cosine of their vectors (`scary` and `horror`: 0.68). No neural
network runs: embedding a phrase is a tokenization and a few row additions, a few microseconds,
with no dependency and nothing sent anywhere; a transformer model would cost tens of megabytes
and milliseconds per query on a cheap TV for little gain on queries of a few words.

The code is in `app/src/lib/search/embedding/`: the tokenizer (BERT's normalizer, word splitting
and WordPiece, as the model's `tokenizer.json` describes them; like Model2Vec, without special
tokens and dropping unknown words), the file's reader and the embedding. `loadSearchAssets`
fetches both files below from the app's own files (`connect-src 'self'`), on demand, the first
time search needs them.

### The files

Both are in `app/static/search/`, made by hand and committed:

- **`search-model.bin`** (about 4.1 MB), in a format of ours (`search-model-format.ts`): the
  byte length of a JSON header (32-bit little-endian), the header (format
  `stargazing-search-model`, version `0`, the dimensions, the token count, and each section's
  offset and length), then the sections: the vocabulary (the tokens in id order, UTF-8, one per
  line), one scale per token (32-bit little-endian floats), and the matrix quantized to one
  signed byte per value, row by row (a value is its byte times its row's scale, the scale being
  the row's largest magnitude over 127). Quantizing makes the file a quarter of the model's
  15 MB and moves similarities by less than 0.001. The reader refuses any other format name or
  version, and sections that don't fit the file or the counts.
- **`keywords.json`** (format `stargazing-search-keywords`, version `0`): the TMDB keywords of
  TMDB's most popular titles (discover by popularity with at least 50 votes: 75 pages of movies,
  35 of series), kept when at least 3 of them carry one, as `[id, name]` pairs, most used first.

### Regenerating them

- `just generate-search-model` downloads `tokenizer.json` and `model.safetensors` from
  huggingface.co at the pinned revision `9b3cff412d30be9ae8603fe10224c224f3401869`, checks their
  SHA-256, checks the tokenizer's settings are the ones the app implements and the matrix's shape,
  and writes `search-model.bin`. Moving to another revision means updating the revision and both
  checksums in `app/scripts/generate-search-model.ts`.
- `just generate-search-keywords` reads TMDB's live API with the app's public key (about 2,200
  requests, six at a time, waiting out rate limits) and writes `keywords.json`.

Hugging Face is called only by this script, run by hand; the app and CI never call it.
