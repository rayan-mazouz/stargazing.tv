/**
 * The spellchecker, off in every session. On Windows and Linux, Chromium downloads its
 * dictionaries from Google's servers (`redirector.gvt1.com`) soon after a session is first used,
 * even with every page's `spellcheck` off: a service outside the app's list (`AGENTS.md`,
 * External services) that the app never needs. With no languages, there is nothing to download.
 * The download starts in a later task than the session's creation, so this runs in the same one.
 * macOS uses the system's spellchecker, which downloads nothing (the call does nothing there).
 * @module
 */

import type { Session } from 'electron';

/** Gives `target` no spellchecker language, before its dictionaries' download starts. */
export function turnOffSpellchecker(target: Pick<Session, 'setSpellCheckerLanguages'>): void {
	target.setSpellCheckerLanguages([]);
}
