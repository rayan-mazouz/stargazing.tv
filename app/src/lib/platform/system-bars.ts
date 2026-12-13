/**
 * Hides the navigation bar while the player shows (its page is a fullscreen one, and the
 * picture-in-picture window has no bars of ours), transient on a swipe from an edge, shown again
 * when the player no longer shows. The status bar is the activity's to hide, always (the app is
 * fullscreen everywhere). Outside the Android app this does nothing.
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
