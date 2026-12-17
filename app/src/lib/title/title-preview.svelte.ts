/**
 * The preview of a title a card shows (AGENTS.md, What the interface shows): which title, where
 * its card is, and the title's details, loaded when the preview opens (and cached by the catalog
 * for its page). One preview shows at a time, drawn by `TitlePreviewLayer` above everything, so
 * the rows' scrolling never clips it. The mouse opens it by resting on a card, and closes it a
 * moment after leaving the card and the preview, so the pointer can reach it; a press anywhere
 * cancels one it has started. A touch holds a card (the card's own long press, owned here so a
 * press that slides re-targets) to open it, and a tap outside closes it. A keyboard, remote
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

/** How long a touch rests on a card before its preview opens. */
export const TOUCH_LONG_PRESS_MS = 500;

/**
 * How long after the finger lifts its press still opens the preview: devices send the browser's
 * long-press `contextmenu` on either side of the pointer's end.
 */
export const PRESS_AFTER_LIFT_MS = 300;

/** How long the click of a press that opened the preview is swallowed. */
const SWALLOW_CLICK_MS = 600;

/** A touch press moved onto a card (see `TitleCard`): the press re-targets to it. */
export const TITLE_PRESS_MOVE = 'titlepressmove';

/** A touch press moved onto a card with its preview open: the preview follows it at once. */
export const TITLE_PRESS_FOLLOW = 'titlepressfollow';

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
	/**
	 * The touch press under way, and its timer: the press belongs to the card the finger rests on,
	 * so a press that slides re-targets (see `pressTouch` and `movePressTouch`), and the card whose
	 * pointer the WebView captured can end it for whichever card holds it now.
	 */
	#touchPress: { readonly title: TitleSummary; readonly card: HTMLElement } | undefined;
	#touchTimer: ReturnType<typeof setTimeout> | undefined;
	#touchLiftTimer: ReturnType<typeof setTimeout> | undefined;
	/** Until when the click of a press that opened the preview is swallowed. */
	#swallowUntil = 0;
	/**
	 * A finger down outside the open preview, and that preview, which closes as it lifts: until
	 * then, the preview counts as closing, so the press can't make it follow the finger, and a
	 * press held on its own card keeps it.
	 */
	#tapOutside: { readonly pointerId: number; readonly preview: OpenPreview } | undefined;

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
		this.#clearTouchTimer();
		if (this.current?.cause === 'touch' && this.current.title === title) {
			// Held on its own card, a preview a tap was closing stays.
			this.#tapOutside = undefined;
			return;
		}
		this.#swallowUntil = performance.now() + SWALLOW_CLICK_MS;
		this.#open(title, card, 'touch');
	}

	/**
	 * A touch starts on `card`: its preview opens if the finger rests. A press that slides ends
	 * here and re-targets (`movePressTouch`), so this always starts the rest from scratch.
	 */
	pressTouch(title: TitleSummary, card: HTMLElement): void {
		this.#cancelTouchPress();
		this.#touchPress = { title, card };
		this.#touchTimer = setTimeout(() => {
			this.#touchTimer = undefined;
			this.openPressed(title, card);
		}, TOUCH_LONG_PRESS_MS);
	}

	/**
	 * The press moved onto `card` and settled there: the press follows the finger, and a preview
	 * already open follows it at once (it belongs to the card the finger rests on).
	 */
	movePressTouch(title: TitleSummary, card: HTMLElement): void {
		if (this.current?.cause === 'touch') {
			this.#touchPress = { title, card };
			this.openPressed(title, card);
			return;
		}
		this.pressTouch(title, card);
	}

	/** Whether a touch press is waiting to open its preview. */
	/** Whether a touch's preview is open, and not closing as a finger outside it lifts. */
	get touchOpen(): boolean {
		return this.current?.cause === 'touch' && this.current !== this.#tapOutside?.preview;
	}

	/** A finger went down outside the open preview: it closes as that finger lifts. */
	tapOutside(pointerId: number): void {
		if (this.current !== undefined) this.#tapOutside = { pointerId, preview: this.current };
	}

	/**
	 * The finger `pointerId` lifted: the preview it went down beside closes, unless the press
	 * opened another or kept it meanwhile; whether it closed.
	 */
	liftTap(pointerId: number): boolean {
		const tap = this.#tapOutside;
		if (tap?.pointerId !== pointerId) return false;
		this.#tapOutside = undefined;
		if (this.current !== tap.preview) return false;
		this.close();
		return true;
	}

	/** The page took the gesture of `pointerId` over (a scroll): it is no tap. */
	forgetTap(pointerId: number): void {
		if (this.#tapOutside?.pointerId === pointerId) this.#tapOutside = undefined;
	}

	get touchPressPending(): boolean {
		return this.#touchTimer !== undefined;
	}

	/** Whether a touch press is under way, waiting or holding its preview open. */
	get touchPressActive(): boolean {
		return this.#touchPress !== undefined;
	}

	/** Opens the preview of the press under way: the browser's long-press moment. */
	openPressedNow(): void {
		const press = this.#touchPress;
		if (press === undefined) return;
		this.openPressed(press.title, press.card);
	}

	/**
	 * The pointer is gone from the press (the finger lifted, or a scroll took the gesture over):
	 * the press no longer opens on its own, and outlives it for a moment, since the browser's
	 * long-press `contextmenu` may arrive just after the pointer's end.
	 */
	dropTouchPress(): void {
		this.#clearTouchTimer();
		clearTimeout(this.#touchLiftTimer);
		this.#touchLiftTimer = setTimeout(this.#cancelTouchPress, PRESS_AFTER_LIFT_MS);
	}

	/**
	 * The touch press is over: the gesture became a scroll, or the lift's grace ran out.
	 */
	readonly #cancelTouchPress = (): void => {
		clearTimeout(this.#touchTimer);
		clearTimeout(this.#touchLiftTimer);
		this.#touchTimer = undefined;
		this.#touchLiftTimer = undefined;
		this.#touchPress = undefined;
	};

	/** The touch press is cancelled: the gesture became a scroll, or the finger left the cards. */
	cancelTouchPress(): void {
		this.#cancelTouchPress();
	}

	#clearTouchTimer(): void {
		clearTimeout(this.#touchTimer);
		this.#touchTimer = undefined;
	}

	/** The click of the card the press was on: a press that opened the preview is swallowed. */
	touchClick(event: MouseEvent): void {
		if (performance.now() < this.#swallowUntil) {
			event.preventDefault();
			return;
		}
		if (this.current?.cause === 'pointer') this.close();
	}

	/** A click or a tap anywhere cancels a hover the pointer has started, but not opened. */
	cancelScheduled(): void {
		this.#clearTimer();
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
		// A preview that closes takes its pending touch press with it (a scroll's, a tap's); the
		// press itself outlives this until its lift's grace, so the late `contextmenu` still opens.
		this.#clearTouchTimer();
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
