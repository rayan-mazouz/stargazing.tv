/**
 * The app's side of the Android shell. In the Android app, the system's Back button and a
 * remote's Back key reach the app through Capacitor's App plugin (`backButton`) and follow
 * `backAction`: close the open dialog or menu, go back, go home, or leave the app. Invite links
 * that open the app (Android App Links, `appUrlOpen`) open their room page, once validated by
 * `inviteLinkPath`. Capacitor is loaded on demand, and outside the Android app this does nothing.
 * @module
 */

import { PUBLIC_WEBSITE_ORIGIN } from '$app/env/public';
import { goto } from '$app/navigation';
import { resolve } from '$app/paths';
import { page } from '$app/state';
import { backAction, inviteLinkPath } from './android-navigation.ts';

/**
 * The open layers Back closes: horizon-design's dialogs, menus and lists (built on Ark UI, which
 * marks an open one with `data-state="open"` and closes it on Escape).
 */
const OPEN_LAYER = ['dialog', 'alertdialog', 'menu', 'listbox']
	.map((role) => `[role="${role}"][data-state="open"]`)
	.join(', ');

/**
 * Connects the app to the Android shell for as long as the element it is attached to lives (the
 * root layout's): a Svelte attachment, which returns the function that disconnects it.
 */
export function attachAndroidShell(): () => void {
	let disconnect: (() => void) | undefined;
	let detached = false;
	void connect().then((connected) => {
		if (detached) connected?.();
		else disconnect = connected;
	});
	return () => {
		detached = true;
		disconnect?.();
	};
}

/**
 * Starts listening to the shell's Back and link events, and returns the function that stops, or
 * `undefined` outside the Android app or if the plugin can't be reached. In that case the shell
 * keeps its own Back behaviour (back in the WebView's history), so nothing is lost.
 */
async function connect(): Promise<(() => void) | undefined> {
	try {
		const [{ Capacitor }, { App }] = await Promise.all([
			import('@capacitor/core'),
			import('@capacitor/app')
		]);
		if (Capacitor.getPlatform() !== 'android') return undefined;
		const listeners = await Promise.all([
			App.addListener('backButton', ({ canGoBack }) => {
				goBack(canGoBack, () => void App.exitApp());
			}),
			// The shell keeps the link that launched the app until this listener exists, so a cold
			// start through an invite link arrives here too.
			App.addListener('appUrlOpen', ({ url }) => {
				const path = inviteLinkPath(url, PUBLIC_WEBSITE_ORIGIN);
				// eslint-disable-next-line svelte/no-navigation-without-resolve -- resolve() takes only routes that exist, and the room route comes with watch together (M10)
				if (path !== undefined) void goto(path);
			})
		]);
		return () => {
			for (const listener of listeners) void listener.remove();
		};
	} catch {
		return undefined;
	}
}

/** Applies Back: `canGoBack` comes from the WebView, `exit` leaves the app. */
function goBack(canGoBack: boolean, exit: () => void): void {
	const layer = document.querySelector(OPEN_LAYER);
	const action = backAction({
		layerOpen: layer !== null,
		atHome: page.route.id === '/',
		canGoBack
	});
	switch (action) {
		case 'closeLayer':
			// The layer closes on Escape, from wherever focus is inside it.
			(document.activeElement ?? document.body).dispatchEvent(
				new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true })
			);
			return;
		case 'historyBack':
			history.back();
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
