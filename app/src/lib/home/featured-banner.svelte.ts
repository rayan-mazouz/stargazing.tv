/**
 * What the home page's featured banner shows. The page renders without waiting for the featured
 * title's details (a large response, with its logo, runtime and trailer): the banner first shows
 * the first candidate's backdrop alone, in the space the banner takes, so the backdrop (the
 * page's largest image) loads at once; then the featured title with its details, which is that
 * candidate unless TMDB says its page doesn't exist. When no candidate's page exists, which only
 * happens when TMDB's details disagree with its lists, the banner goes away.
 * @module
 */

import type { MovieDetails } from '#lib/catalog/movie-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';

/** A featured title, with its details when they could be read. */
export interface FeaturedTitle {
	readonly title: TitleSummary;
	readonly details: MovieDetails | undefined;
}

/** What the banner shows. */
type FeaturedBannerState =
	| { readonly status: 'loading'; readonly title: TitleSummary }
	| ({ readonly status: 'loaded' } & FeaturedTitle)
	| { readonly status: 'none' };

/** The banner's first candidate, and the promise of the featured title. */
export interface FeaturedCandidates {
	readonly first: TitleSummary;
	readonly chosen: Promise<FeaturedTitle | undefined>;
}

/** The banner's state: its first candidate's backdrop, then the featured title, if any. */
export class FeaturedBanner {
	current: FeaturedBannerState = $state.raw({ status: 'none' });

	constructor(candidates: FeaturedCandidates | undefined) {
		if (candidates === undefined) return;
		this.current = { status: 'loading', title: candidates.first };
		void candidates.chosen.then((featured) => {
			this.current =
				featured === undefined ? { status: 'none' } : { status: 'loaded', ...featured };
		});
	}
}
