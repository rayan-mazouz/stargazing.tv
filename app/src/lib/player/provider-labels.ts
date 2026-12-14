/**
 * The name a provider goes by in notices ("Now playing from …", a room's "Alex switched to …"):
 * its own, or for Vega's versions, Vega with the version's language ("Vega (English)"), since
 * the menus show them as one provider and a notice must still tell which plays.
 * @module
 */

import { formatLanguage } from '#lib/i18n/format.ts';
import { m } from '#lib/i18n/messages/messages.js';
import { shownProvider } from '#lib/streams/provider-versions.ts';
import { STREAM_AUDIO_LANGUAGES } from '#lib/streams/stream-audio.ts';
import type { ProviderIdentity } from '#lib/streams/stream-lookup.ts';

/** The name of the provider `name`, among the providers asked, `providers`. */
export function providerLabel(name: string, providers: readonly ProviderIdentity[]): string {
	const provider = providers.find((each) => each.name === name);
	if (provider?.audio === undefined) return name;
	return m.player_provider_audio({
		provider: shownProvider(provider),
		language: formatLanguage(STREAM_AUDIO_LANGUAGES[provider.audio])
	});
}
