/**
 * Hides the system's bars while the player covers the app's whole window (a phone held sideways,
 * cinema mode, fullscreen): Android's immersive mode, the bars coming back with a swipe from the
 * screen's edge, and shown again when the player no longer covers the window. Outside the
 * Android app this does nothing: a browser's fullscreen hides its own bars, and the desktop
 * window has none of ours.
 * @module
 */
import { androidShellPlugin } from './android-plugin.ts';

/** The state the shell was last asked for, so a change is asked once. */
let hidden = false;

/**
 * Hides the system's bars (`true`) or shows them. Best effort: outside the Android app, or if
 * the plugin can't be reached, the bars stay as they are, which is all this changes.
 */
export async function setSystemBarsHidden(shouldHide: boolean): Promise<void> {
	if (hidden === shouldHide) return;
	hidden = shouldHide;
	const plugin = await androidShellPlugin();
	await plugin?.shell.setImmersive({ on: shouldHide }).catch(() => undefined);
}
