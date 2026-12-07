/**
 * What `back` does first (AGENTS.md, Input, focus and navigation): an open dialog or menu closes
 * before anything else. Escape reaches it untouched, since it closes on Escape by itself; any other
 * Back (a remote's, a controller's B) sends it that Escape. With nothing open, Escape in a search
 * field with text is the field's (it clears it); otherwise the app's handlers, then history, go
 * back.
 * @module
 */

/** The first thing `back` does. */
export type BackStep =
	/** Leave the key to the open layer or the focused control, which act on Escape themselves. */
	| 'leaveKey'
	/** Send the open layer the Escape it closes on. */
	| 'closeLayer'
	/** Go back: the app's handlers, then history. */
	| 'goBack';

/** Where `back` arrives. */
export interface BackContext {
	/** Whether a dialog or a menu is open. */
	readonly layerOpen: boolean;
	/** Whether `back` comes from the Escape key. */
	readonly escapeKey: boolean;
	/** Whether the focused control uses Escape itself. */
	readonly controlKeepsEscape: boolean;
}

/** The first thing `back` does in `context`. */
export function backStep(context: BackContext): BackStep {
	if (context.layerOpen) return context.escapeKey ? 'leaveKey' : 'closeLayer';
	return context.escapeKey && context.controlKeepsEscape ? 'leaveKey' : 'goBack';
}
