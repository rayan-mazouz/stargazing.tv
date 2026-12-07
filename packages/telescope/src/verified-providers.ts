/**
 * The providers telescope uses: the ones whose streams it has been verified to read. Lookups
 * ask only these; the live check (`just check-providers`) still probes every provider the site
 * lists, to notice when another one starts serving streams.
 *
 * @module
 */
import type { Provider } from './stream-api.ts';

/**
 * Providers whose streams this library has been verified to read (their replies, playlists,
 * segments, captions, thumbnails and chapters; see the README's provider table), by the name
 * the site lists them under.
 *
 * A provider the site lists that isn't here (Sirius, which has never served a stream, or a new
 * one) is never asked: nothing says the library reads its streams right. Daily maintenance
 * fails when one starts serving the reference titles, so it can be checked by hand and added.
 */
export const VERIFIED_PROVIDERS: readonly string[] = Object.freeze(['Light', 'Nebula', 'Polaris']);

/** The verified providers among those the site lists, in the site's order. */
export function verifiedProviders(listed: readonly Provider[]): readonly Provider[] {
	return listed.filter((provider) => VERIFIED_PROVIDERS.includes(provider.name));
}
