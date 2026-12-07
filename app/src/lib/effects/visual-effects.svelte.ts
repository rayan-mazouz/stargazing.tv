/**
 * The visual effects in effect (AGENTS.md, Visual effects): full (blur, transparency, decorative
 * animations) or reduced. "Full" and "Reduced" are the user's choice; "Automatic" starts full, or
 * reduced when the system asks for less transparency or this device was found too slow before,
 * and watches the frame rate while something animates, switching to reduced (and remembering it
 * on the device) once frames drop persistently. The root layout applies the result to `<html>`
 * as `data-effects`, which the stylesheet's `glass` surfaces and animations follow.
 * @module
 */

import { createContext } from 'svelte';
import { MediaQuery } from 'svelte/reactivity';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { watchFrameRate } from './frame-watch.ts';

/** The visual effects in effect for the app. */
export class VisualEffects {
	readonly #settings: SettingsState;
	readonly #reducedTransparency = new MediaQuery('(prefers-reduced-transparency: reduce)');

	constructor(settings: SettingsState) {
		this.#settings = settings;
	}

	/** Whether the effects are reduced now. */
	readonly reduced = $derived.by(() => {
		switch (this.#settings.visualEffects) {
			case 'full':
				return false;
			case 'reduced':
				return true;
			case 'automatic':
				return this.#reducedTransparency.current || this.#settings.visualEffectsReducedByWatch;
			default: {
				const unknownChoice: never = this.#settings.visualEffects;
				return unknownChoice;
			}
		}
	});

	/**
	 * Attaches to the root layout: keeps `data-effects` on `<html>` in step, and runs the frame
	 * watch while the effects are automatic and still full.
	 */
	readonly attach = (): (() => void) | undefined => {
		document.documentElement.dataset['effects'] = this.reduced ? 'reduced' : 'full';
		if (this.reduced || this.#settings.visualEffects !== 'automatic') return undefined;
		return watchFrameRate(() => {
			this.#settings.rememberReducedVisualEffects();
		});
	};
}

/** Reads and provides the app's {@link VisualEffects} through context. */
export const [getVisualEffects, setVisualEffects] = createContext<VisualEffects>();
