/**
 * The preview of a title a card shows (AGENTS.md, What the interface shows): which title, where
 * its card is, and the title's details, loaded when the preview opens (and cached by the catalog
 * for its page). One preview shows at a time, drawn by `TitlePreviewLayer` above everything, so
 * the rows' scrolling never clips it. The mouse opens it by resting on a card, and closes it a
 * moment after leaving the card and the preview, so the pointer can reach it. A touch holds a
 * card (the card's own long press) to open it, and a tap outside closes it. A keyboard, remote
 * or controller opens it only by holding `select` on a card (the input module's held `select`),
 * with the focus in it until Back, which gives the focus back to the card; while a card has such
 * focus, a hint under it says so. It is a convenience: everything it shows is on the title page.
 * @module
 */

import { createContext } from 'svelte';
import type { CatalogClient } from '#lib/catalog/catalog-client.ts';
import type { TitleDetails } from '#lib/catalog/title-details.ts';
import type { TitleSummary } from '#lib/catalog/title-summary.ts';

/** How long the pointer rests on a card before its preview opens. */
export const POINTER_DELAY_MS = 700;

/** How long the preview stays after the pointer leaves, so it can move onto the preview. */
export const CLOSE_DELAY_MS = 200;

/** The preview on screen. */
export interface OpenPreview {
	readonly title: TitleSummary;
	/** The card's box, in the viewport's coordinates, when the preview opened. */
	readonly anchor: DOMRectReadOnly;
	/** What opened it: the pointer resting on the card, or `select` held on it. */
	readonly cause: PreviewCause;
}

/** What opens a preview. */
export type PreviewCause = 'pointer' | 'held' | 'touch';

/** The app's one title preview. */
export class TitlePreview {
	current: OpenPreview | undefined = $state.raw();
	details: TitleDetails | undefined = $state.raw();
	/**
	 * The card that has the focus of a keyboard, remote or controller, whose preview a held
	 * `select` opens: the hint shows under it meanwhile.
	 */
	focusedCard: HTMLElement | undefined = $state.raw();

	readonly #catalog: CatalogClient;
	#timer: ReturnType<typeof setTimeout> | undefined;
	#loading: AbortController | undefined;
	/** The card a held `select` opened the preview of, which the focus returns to. */
	#heldCard: HTMLElement | undefined;

	constructor(catalog: CatalogClient) {
		this.#catalog = catalog;
	}

	/** The pointer rests on `card`: opens its preview after a moment, unless it leaves before. */
	schedule(title: TitleSummary, card: HTMLElement): void {
		if (this.current !== undefined && this.current.cause !== 'pointer') return;
		this.#clearTimer();
		if (this.current?.title === title) return;
		this.#timer = setTimeout(() => {
			this.#open(title, card, 'pointer');
		}, POINTER_DELAY_MS);
	}

	/** The pointer left the card or the preview: closes a preview it opened, after a moment. */
	leave(): void {
		if (this.current !== undefined && this.current.cause !== 'pointer') return;
		this.#clearTimer();
		if (this.current === undefined) return;
		this.#timer = setTimeout(() => {
			this.close();
		}, CLOSE_DELAY_MS);
	}

	/** The pointer is on the preview itself: keeps it open. */
	stay(): void {
		this.#clearTimer();
	}

	/** `select` was held on `card`: opens its preview at once, with the focus in it. */
	openHeld(title: TitleSummary, card: HTMLElement): void {
		this.#clearTimer();
		this.#open(title, card, 'held');
		this.#heldCard = card;
	}

	/** A touch held on `card`: opens its preview, a modal dialog like a held `select`'s. */
	openPressed(title: TitleSummary, card: HTMLElement): void {
		this.#clearTimer();
		this.#open(title, card, 'touch');
	}

	/** The Back action: closes the preview, the focus back on its card; whether it was open. */
	readonly dismiss = (): boolean => {
		if (this.current === undefined) return false;
		const card = this.#heldCard;
		this.close();
		if (card?.isConnected === true) card.focus({ preventScroll: true, focusVisible: true });
		return true;
	};

	/** Closes the preview at once: the page scrolled or changed. */
	close = (): void => {
		this.#clearTimer();
		this.#hide();
	};

	#hide(): void {
		this.#heldCard = undefined;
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
	}
}

/** Reads and provides the app's {@link TitlePreview} through context. */
export const [getTitlePreview, setTitlePreview] = createContext<TitlePreview>();
