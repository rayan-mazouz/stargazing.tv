/**
 * The player's fullscreen control on a phone in the Android app, whose WebView has no fullscreen:
 * the player covers the whole screen when the phone is held sideways, so the control turns the
 * screen sideways (or upright again) through our plugin, which gives it back to the sensor once
 * the phone is held that way (`ScreenTurn.kt`). Outside the Android app there is nothing to turn.
 * @module
 */

import { androidShellPlugin } from './android-plugin.ts';

/** Where the screen turns: `sideways`, `upright`, or back to the sensor (`free`). */
export type ScreenTurn = 'sideways' | 'upright' | 'free';

/** Whether this shell turns its screen for the player: the Android app's. */
export async function screenTurns(): Promise<boolean> {
	return (await androidShellPlugin()) !== undefined;
}

/** Turns the screen `to`. Best effort: a screen that can't turn stays as it is. */
export async function turnScreen(to: ScreenTurn): Promise<void> {
	const plugin = await androidShellPlugin();
	await plugin?.shell.turnScreen({ to }).catch(() => undefined);
}
