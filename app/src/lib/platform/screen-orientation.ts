/**
 * The phone's fullscreen, through the Android shell: the WebView has no Fullscreen API, so the
 * player fills a phone's screen by holding the screen sideways (`landscape`) and letting the
 * layout follow the viewport, as it does for a phone turned by hand. Releasing it lets the screen
 * follow how the phone is held again. Outside the Android app this does nothing.
 * @module
 */
import { androidShellPlugin } from './android-plugin.ts';

/** The state the shell was last asked for, so a change is asked once. */
let sideways = false;

/**
 * Holds the screen sideways (`true`) or lets it follow how the phone is held (`false`). Best
 * effort: outside the Android app, or if the plugin can't be reached, the screen stays as it is.
 */
export async function setSideways(shouldHold: boolean): Promise<void> {
	if (sideways === shouldHold) return;
	sideways = shouldHold;
	const plugin = await androidShellPlugin();
	await plugin?.shell
		.setOrientation({ orientation: shouldHold ? 'landscape' : 'unspecified' })
		.catch(() => undefined);
}
