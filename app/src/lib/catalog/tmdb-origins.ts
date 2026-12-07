/**
 * TMDB's origins: its API, which serves every title, person and list, and its image server,
 * which serves every poster, backdrop, still and photo. They are fixed by TMDB, not configured
 * per environment. The content security policy allows exactly these two, and the catalog client
 * builds every TMDB URL on them.
 * @module
 */

/** The origin of TMDB's API (version 3, under `/3`). */
export const TMDB_API_ORIGIN = 'https://api.themoviedb.org';

/** The origin of TMDB's image server (images under `/t/p/{size}{file path}`). */
export const TMDB_IMAGE_ORIGIN = 'https://image.tmdb.org';
