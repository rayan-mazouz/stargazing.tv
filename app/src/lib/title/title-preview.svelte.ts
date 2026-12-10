/**
 * The preview of a title a card shows when the pointer rests on it, or focus stays on it, for a
 * moment (AGENTS.md, What the interface shows): which title, where its card is, and the title's
 * details, loaded when the preview opens (and cached by the catalog for its page). One preview
 * shows at a time, drawn by `TitlePreviewLayer` above everything, so the rows' scrolling never
 * clips it. The menu action opens the focused card's preview at once, and Back closes it. A
 * preview focus opened closes the moment focus leaves its card, so moving through a row with the
 * arrows never leaves one behind; a pointer's waits a moment, so the pointer can reach it. It is
 * a convenience: everything it shows is on the title page.
 * @module
 */

import { createContext } from 'svelte';
import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { TitleDetails } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';

/** How long the pointer rests on a card before its preview opens. */
export const POINTER_DELAY_MS = 700;

/** How long focus stays on a card before its preview opens. */
export const FOCUS_DELAY_MS = 1200;

/** How long the preview stays after the pointer leaves, so it can move onto the preview. */
export const CLOSE_DELAY_MS = 200;

/** The preview on screen. */
export interface OpenPreview {
	readonly title: TitleSummary;
	/** The card's box, in the viewport's coordinates, when the preview opened. */
	readonly anchor: DOMRectReadOnly;
	/** What opened it: the pointer resting on the card, or focus staying on it. */
	readonly cause: PreviewCause;
}

/** What opens a preview. */
export type PreviewCause = 'pointer' | 'focus';

/** The app's one title preview. */
export class TitlePreview {
	current: OpenPreview | undefined = $state.raw();
	details: TitleDetails | undefined = $state.raw();

	readonly #catalog: CatalogClient;
	/** The card focus rests on, whose preview the menu action opens at once. */
	#focusedCard: { readonly title: TitleSummary; readonly card: HTMLElement } | undefined;
	#timer: ReturnType<typeof setTimeout> | undefined;
	/** What the pending timer does: open a preview for the pointer or focus, or close one. */
	#timerPurpose: PreviewCause | 'close' | undefined;
	#loading: AbortController | undefined;

	constructor(catalog: CatalogClient) {
		this.#catalog = catalog;
	}

	/** Opens the preview of `title` after a moment, unless the card is left before. */
	schedule(title: TitleSummary, card: HTMLElement, cause: PreviewCause): void {
		this.#clearTimer();
		if (cause === 'focus') this.#focusedCard = { title, card };
		if (this.current?.title === title) return;
		// Focus moved to another card: no preview stays open on a card focus has left.
		if (cause === 'focus') this.#hide();
		this.#timerPurpose = cause;
		this.#timer = setTimeout(
			() => {
				this.#open(title, card, cause);
			},
			cause === 'pointer' ? POINTER_DELAY_MS : FOCUS_DELAY_MS
		);
	}

	/** The pointer left the card or the preview: closes it after a moment. */
	leave(): void {
		this.#clearTimer();
		if (this.current === undefined) return;
		this.#timerPurpose = 'close';
		this.#timer = setTimeout(() => {
			this.close();
		}, CLOSE_DELAY_MS);
	}

	/**
	 * Focus left the card: its preview, if focus opened it or is about to, closes at once. A
	 * preview the pointer opened stays until the pointer leaves.
	 */
	blur(): void {
		this.#focusedCard = undefined;
		if (this.#timerPurpose === 'focus') this.#clearTimer();
		if (this.current?.cause === 'focus') this.#hide();
	}

	/** The pointer is on the preview itself: keeps it open. */
	stay(): void {
		this.#clearTimer();
	}

	/**
	 * The menu action: opens the preview of the card focus rests on at once, or closes it if it is
	 * open; whether there was such a card.
	 */
	readonly openFocused = (): boolean => {
		const focused = this.#focusedCard;
		if (focused === undefined) return false;
		if (document.activeElement !== focused.card) return false;
		this.#clearTimer();
		if (this.current?.title === focused.title) this.close();
		else this.#open(focused.title, focused.card, 'focus');
		return true;
	};

	/** The Back action: closes the preview; whether it was open. */
	readonly dismiss = (): boolean => {
		if (this.current === undefined) return false;
		this.close();
		return true;
	};

	/** Closes the preview at once: the page scrolled or changed. */
	close = (): void => {
		this.#clearTimer();
		this.#hide();
	};

	#hide(): void {
		this.#loading?.abort();
		this.#loading = undefined;
		this.current = undefined;
		this.details = undefined;
	}

	#open(title: TitleSummary, card: HTMLElement, cause: PreviewCause): void {
		if (!card.isConnected) return;
		this.close();
		this.current = { title, anchor: card.getBoundingClientRect(), cause };
		const loading = new AbortController();
		this.#loading = loading;
		void this.#load(title, loading.signal);
	}

	async #load(title: TitleSummary, signal: AbortSignal): Promise<void> {
		const context = { fetch, signal };
		const result =
			title.kind === 'movie'
				? await this.#catalog.movie(title.id, context)
				: await this.#catalog.series(title.id, context);
		// Without its details, the preview still shows what the card knew.
		if (result.ok && this.current?.title === title) this.details = result.value;
	}

	#clearTimer(): void {
		clearTimeout(this.#timer);
		this.#timer = undefined;
		this.#timerPurpose = undefined;
	}
}

/** Reads and provides the app's {@link TitlePreview} through context. */
export const [getTitlePreview, setTitlePreview] = createContext<TitlePreview>();
