/**
 * The spellchecker, off in every session: the page's, the stream proxy's, electron-updater's
 * and any other. On Windows and Linux, Chromium downloads its dictionaries from Google's servers
 * (`redirector.gvt1.com`) soon after a session is first used, even with every page's
 * `spellcheck` off: a service outside the app's list (`AGENTS.md`, External services) that the
 * app never needs. With no languages, there is nothing to download. The download starts in a
 * later task than the session's creation, and Electron announces each session as it creates it
 * (`session-created`), so each gets no language in time. macOS uses the system's spellchecker,
 * which downloads nothing (the call does nothing there).
 * @module
 */

import type { App, Session } from 'electron';

/** Gives `target` no spellchecker language, before its dictionaries' download starts. */
function turnOffSpellchecker(target: Session): void {
	target.setSpellCheckerLanguages([]);
}

/** Turns the spellchecker off in every session `app` creates from now on; call before it's ready. */
export function turnOffSpellcheckers(app: Pick<App, 'on'>): void {
	app.on('session-created', turnOffSpellchecker);
}
