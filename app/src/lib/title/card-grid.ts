/**
 * The layout every list of cards shares: columns that follow the width of the screen, the cards
 * wrapping onto as many lines as they need, with room between them for a focused card's ring and
 * its lift. Titles take poster-sized columns; people slightly narrower ones.
 * @module
 */

/** The classes of a grid of title cards. */
export const TITLE_GRID_CLASS =
	'grid grid-cols-[repeat(auto-fill,minmax(min(9rem,40vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(10rem,1fr))] 2xl:grid-cols-[repeat(auto-fill,minmax(12rem,1fr))]';

/** The `sizes` of a poster in a grid of {@link TITLE_GRID_CLASS}. */
export const TITLE_GRID_SIZES =
	'(min-width: 96rem) 12rem, (min-width: 64rem) 11rem, (min-width: 40rem) 10rem, 45vw';

/** The classes of a grid of person cards. */
export const PERSON_GRID_CLASS =
	'grid grid-cols-[repeat(auto-fill,minmax(min(7rem,30vw),1fr))] gap-x-4 gap-y-6 lg:grid-cols-[repeat(auto-fill,minmax(9rem,1fr))]';
