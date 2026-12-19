/**
 * The screen border (AGENTS.md, Input, focus and navigation): the setting insets the whole
 * interface from each of the screen's edges, which TVs may crop, through `--screen-border-top`,
 * `-right`, `-bottom` and `-left` on `<html>` (see `app.css`); and its setup, a screen of its own shown on the first start: at once on a screen
 * with no pointing device at all (a TV's, the TV layout's), so the welcome screen never shows
 * before it, and otherwise when the first input is a key's or a controller's (see
 * `screen-border-check`); and from Settings and the welcome screen. The check runs once per
 * installation, and only when the settings are saved: otherwise it would come back at every
 * start.
 * @module
 */

import { createContext, tick } from 'svelte';
import type { InputController } from '#lib/input/input-controller.ts';
import { moveFocus, navigationScope, startElement } from '#lib/input/spatial-navigation.ts';
import type { SettingsState } from '#lib/library/settings-state.svelte.ts';
import { SCREEN_EDGES } from '#lib/library/settings.ts';
import { offersScreenBorderSetup } from './screen-border-check.ts';

/** A screen with no pointing device at all, as a TV with its remote has (the TV layout's, see `app.css`). */
const NO_POINTING_DEVICE = '(any-pointer: none)';

/** The screen border and its setup. */
export class ScreenBorder {
	setupOpen = $state(false);

	readonly #settings: SettingsState;
	/** What had focus when the setup opened, which gets it back. */
	#returnFocus: HTMLElement | undefined;

	constructor(settings: SettingsState, input: InputController) {
		this.#settings = settings;
		if (this.#firstStart() && matchMedia(NO_POINTING_DEVICE).matches) {
			settings.checkScreenBorder();
			this.openSetup();
			return;
		}
		input.onFirstInput((first) => {
			if (!this.#firstStart()) return false;
			settings.checkScreenBorder();
			if (!offersScreenBorderSetup(first)) return false;
			this.openSetup();
			return true;
		});
	}

	/** Whether the first start's check is still to come: once per installation, with the settings saved. */
	#firstStart(): boolean {
		return !this.#settings.screenBorderChecked && this.#settings.storage.kind === 'saving';
	}

	/**
	 * Keeps the screen border's properties on `<html>` in step with the setting: the root layout's
	 * attachment.
	 */
	readonly attach = (): (() => void) => {
		const root = document.documentElement;
		const insets = this.#settings.screenBorder;
		for (const edge of SCREEN_EDGES) {
			// Each edge's percent is of the screen's size across it.
			const unit = edge === 'top' || edge === 'bottom' ? 'vh' : 'vw';
			root.style.setProperty(`--screen-border-${edge}`, `${String(insets[edge])}${unit}`);
		}
		return () => {
			for (const edge of SCREEN_EDGES) root.style.removeProperty(`--screen-border-${edge}`);
		};
	};

	/** Shows the setup. */
	openSetup(): void {
		const active = document.activeElement;
		this.#returnFocus =
			active instanceof HTMLElement && active !== document.body ? active : undefined;
		this.setupOpen = true;
	}

	/**
	 * Closes the setup, if it is open, giving focus back once the app is interactive again, or,
	 * on the first start, to the page's first element; whether it was open.
	 */
	readonly closeSetup = (): boolean => {
		if (!this.setupOpen) return false;
		this.setupOpen = false;
		const returnFocus = this.#returnFocus;
		this.#returnFocus = undefined;
		void tick().then(() => {
			if (returnFocus?.isConnected === true) {
				returnFocus.focus({ preventScroll: true });
				return;
			}
			const start = startElement(navigationScope());
			if (start !== undefined) moveFocus(start);
		});
		return true;
	};
}

/** Reads and provides the app's {@link ScreenBorder} through context. */
export const [getScreenBorder, setScreenBorder] = createContext<ScreenBorder>();
