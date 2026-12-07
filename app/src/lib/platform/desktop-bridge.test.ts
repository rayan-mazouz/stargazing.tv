/**
 * Tests of the desktop bridge's detection and of deep links reaching the app, with the bridge
 * faked as the preload exposes it.
 * @module
 */

import { describe, expect, it } from 'vitest';
import { desktopShell } from './desktop-bridge.ts';

/**
 * A fake desktop bridge whose `send` delivers a link as the preload would, and which counts the
 * trailer messages it was asked to send.
 */
function fakeDesktop(version: unknown = 0): {
	host: object;
	send: (link: unknown) => void;
	listening: () => number;
	trailersClosed: () => number;
} {
	const listeners = new Set<(link: unknown) => void>();
	let trailersClosed = 0;
	const bridge = {
		version,
		listenToDeepLinks(listener: (link: unknown) => void) {
			listeners.add(listener);
			return () => listeners.delete(listener);
		},
		trailerClosed() {
			trailersClosed += 1;
		}
	};
	return {
		host: { stargazingDesktop: bridge },
		send: (link) => {
			for (const listener of listeners) listener(link);
		},
		listening: () => listeners.size,
		trailersClosed: () => trailersClosed
	};
}

describe('desktopShell', () => {
	it('finds no shell outside the desktop app', () => {
		expect(desktopShell({})).toBeUndefined();
	});

	it('finds the desktop shell from its bridge', () => {
		expect(desktopShell(fakeDesktop().host)).toBeDefined();
	});

	it('refuses a bridge of another version, or of the wrong shape', () => {
		expect(desktopShell(fakeDesktop(1).host)).toBeUndefined();
		expect(desktopShell({ stargazingDesktop: { version: 0 } })).toBeUndefined();
		expect(
			desktopShell({ stargazingDesktop: { version: 0, listenToDeepLinks: () => undefined } })
		).toBeUndefined();
		expect(desktopShell({ stargazingDesktop: 'desktop' })).toBeUndefined();
	});
});

describe('listenToDeepLinks', () => {
	/** Listens to the desktop shell of `host` and collects the links it hands over. */
	function listen(host: object): { links: unknown[]; stop: () => void } {
		const shell = desktopShell(host);
		if (shell === undefined) throw new Error('expected the desktop shell');
		const links: unknown[] = [];
		return { links, stop: shell.listenToDeepLinks((link) => links.push(link)) };
	}

	it('hands over the links the shell receives', () => {
		const desktop = fakeDesktop();
		const { links } = listen(desktop.host);
		desktop.send({ destination: 'together', code: '7KQ2M9XD' });
		expect(links).toEqual([{ destination: 'together', code: '7KQ2M9XD' }]);
	});

	it('drops invalid links', () => {
		const desktop = fakeDesktop();
		const { links } = listen(desktop.host);
		desktop.send({ destination: 'together', code: '../../settings' });
		desktop.send({ destination: 'together', code: '7kq2-m9xd' });
		desktop.send({ destination: 'elsewhere' });
		desktop.send('stargazing://together/7KQ2M9XD');
		expect(links).toEqual([]);
	});

	it('stops listening when asked', () => {
		const desktop = fakeDesktop();
		const { stop } = listen(desktop.host);
		expect(desktop.listening()).toBe(1);
		stop();
		expect(desktop.listening()).toBe(0);
	});
});

describe('trailerClosed', () => {
	it('tells the shell the trailer dialog closed', () => {
		const desktop = fakeDesktop();
		desktopShell(desktop.host)?.trailerClosed();
		expect(desktop.trailersClosed()).toBe(1);
	});
});
