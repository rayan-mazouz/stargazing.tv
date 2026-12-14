/**
 * Vega's versions shown as one provider (the owner's decision): its English dub is a provider of
 * telescope's of its own (`versionOf` Vega), since the two cuts differ, but the player's provider
 * menu shows Vega once, and its audio menu offers the versions that play here. Which version
 * plays follows the audio the user picked, saved in the settings. Pure, so it is tested alone.
 * @module
 */

import type { StreamAudio } from './stream-audio.ts';
import type { ProviderIdentity, ProviderState } from './stream-lookup.ts';

/** A provider of `ProviderState` that has a stream this device plays. */
export type PlayableProvider = Extract<ProviderState, { status: 'playable' }>;

/** The name `provider` shows under: what it is a version of, or its own. */
export function shownProvider(provider: Pick<ProviderIdentity, 'name' | 'versionOf'>): string {
	return provider.versionOf ?? provider.name;
}

/** The versions of the provider shown as `shown`, in the lookup's order (the original first). */
function versionsOf(states: readonly ProviderState[], shown: string): readonly ProviderState[] {
	return states.filter((state) => shownProvider(state) === shown);
}

/**
 * The version of the provider shown as `shown` to play: the playable one in `audio`, otherwise the
 * first playable one; `undefined` when none plays here.
 */
export function versionToPlay(
	states: readonly ProviderState[],
	shown: string,
	audio: StreamAudio
): PlayableProvider | undefined {
	const playable = versionsOf(states, shown).filter(
		(state): state is PlayableProvider => state.status === 'playable'
	);
	return playable.find((state) => state.audio === audio) ?? playable[0];
}

/**
 * How a provider ranks as its versions' face in the menu: playable first, then still looking,
 * then the rest, the earlier version on a tie.
 */
function menuRank(state: ProviderState): number {
	if (state.status === 'playable') return 0;
	if (state.status === 'pending') return 1;
	return 2;
}

/**
 * The provider menu: one entry per shown provider, in the lookup's order, standing as its version
 * to play (`versionToPlay`), or while none plays, its version that tells the most (still looking
 * before having nothing), under the shown name.
 */
export function providerMenu(
	states: readonly ProviderState[],
	audio: StreamAudio
): readonly ProviderState[] {
	const shownNames = [...new Set(states.map(shownProvider))];
	return shownNames.flatMap((shown) => {
		const playing = versionToPlay(states, shown, audio);
		const [face] = versionsOf(states, shown).toSorted(
			(first, second) => menuRank(first) - menuRank(second)
		);
		const entry = playing ?? face;
		return entry === undefined ? [] : [{ ...entry, name: shown, versionOf: undefined }];
	});
}

/**
 * The audio menu of the provider `playing` (the stream playing's): its versions that play here,
 * in the lookup's order, when there are several; empty otherwise.
 */
export function audioVersions(
	states: readonly ProviderState[],
	playing: string
): readonly PlayableProvider[] {
	const current = states.find((state) => state.name === playing);
	if (current === undefined) return [];
	const playable = versionsOf(states, shownProvider(current)).filter(
		(state): state is PlayableProvider => state.status === 'playable' && state.audio !== undefined
	);
	return playable.length > 1 ? playable : [];
}
