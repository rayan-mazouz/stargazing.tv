/**
 * The app's side of the Android shell. The system's Back (the button, the gesture, a remote's Back
 * key, and a controller's B, which Android also sends as Back) reaches the app through
 * Capacitor's App plugin (`backButton`) and goes to the input module as a `back` press, which
 * closes an open dialog, menu, preview or setup first, and counts a controller's B once. When
 * nothing in the app took it, `backAction` decides: go back, go home, or leave the app. Invite
 * links that open the app (Android App Links, `appUrlOpen`) open their room page, once validated
 * by `inviteLinkCode`. Capacitor is loaded on demand, and outside the Android app this does
 * nothing.
 * @module
 */

import { PUBLIC_WEBSITE_ORIGIN } from '$app/env/public';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import type { InputController } from '#lib/input/input-controller.ts';
import { backAction, inviteLinkCode, type BackAction } from './android-navigation.ts';
import { openRoomPage } from './open-room-page.ts';

/**
 * Connects the app to the Android shell for as long as the element it is attached to lives (the
 * root layout's), with Back going to `input`: a Svelte attachment, which returns the function that
 * disconnects it.
 */
export function attachAndroidShell(input: InputController): () => () => void {
	return () => {
		let disconnect: (() => void) | undefined;
		let detached = false;
		void connect(input).then((connected) => {
			if (detached) connected?.();
			else disconnect = connected;
		});
		return () => {
			detached = true;
			disconnect?.();
		};
	};
}

/**
 * Starts listening to the shell's Back and link events, and returns the function that stops, or
 * `undefined` outside the Android app or if the plugin can't be reached. In that case the shell
 * keeps its own Back behaviour (back in the WebView's history), so nothing is lost.
 */
async function connect(input: InputController): Promise<(() => void) | undefined> {
	try {
		const [{ Capacitor }, { App }] = await Promise.all([
			import('@capacitor/core'),
			import('@capacitor/app')
		]);
		if (Capacitor.getPlatform() !== 'android') return undefined;
		const listeners = await Promise.all([
			App.addListener('backButton', input.systemBack),
			// The shell keeps the link that launched the app until this listener exists, so a cold
			// start through an invite link arrives here too.
			App.addListener('appUrlOpen', ({ url }) => {
				const code = inviteLinkCode(url, PUBLIC_WEBSITE_ORIGIN);
				if (code !== undefined) openRoomPage(code);
			})
		]);
		const stopGoingBack = input.goBackWith({
			goBack: () => {
				void goBack(() => void App.exitApp());
			},
			// Only the home page's Back leaves the app (see `backAction`), whatever lies behind it.
			leavesApp: () => atHome()
		});
		return () => {
			stopGoingBack();
			for (const listener of listeners) void listener.remove();
		};
	} catch {
		return undefined;
	}
}

/** Whether the home page shows. */
function atHome(): boolean {
	return page.route.id === '/';
}

/**
 * Goes back as `backAction` decides, once nothing in the app took Back; `exit` leaves the app.
 * The history's rules (`history-back`) load on the first Back, off the first screen.
 */
async function goBack(exit: () => void): Promise<void> {
	const { goBackInHistory, hasPageBehind } = await import('#lib/shell/history-back.ts');
	const action: BackAction = backAction({ atHome: atHome(), canGoBack: hasPageBehind() });
	switch (action) {
		case 'historyBack':
			goBackInHistory();
			return;
		case 'goHome':
			void goto(resolve('/'), { replace: true });
			return;
		case 'exit':
			exit();
			return;
		default: {
			const unhandled: never = action;
			throw new Error(`Unhandled Back action: ${String(unhandled)}`);
		}
	}
}
