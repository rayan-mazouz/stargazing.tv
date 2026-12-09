/**
 * The download page's access to the builds: the invite code being typed, and what it unlocks
 * (see `#lib/releases/release-lookup`). The code is read from the page's address fragment when a
 * link carries one (`#code=…`, see `#lib/releases/download-fragment`), and kept nowhere else: not
 * in a cookie, not in storage. A new lookup aborts the one before it, and leaving the page aborts
 * the last.
 * @module
 */

import { untrack } from 'svelte';
import type { DownloadOrigin } from '#lib/configuration/website-configuration.ts';
import { parseDownloadFragment } from '#lib/releases/download-fragment.ts';
import type { AppPath } from '@stargazing/releases/app-path';
import { findRelease, type ReleaseLookupError } from '#lib/releases/release-lookup.ts';
import type { Platform, ReleaseManifest } from '@stargazing/releases/release-manifest';

/** Why the page shows no builds after a lookup. */
export type DownloadAccessError = Exclude<ReleaseLookupError, 'aborted'>;

/** Where the page is with the code. */
export type DownloadAccessState =
	/** No code tried yet. */
	| { readonly status: 'locked' }
	/** A code is being looked up. */
	| { readonly status: 'checking' }
	/** The code (normalized) works: the latest release's builds, under its app path. */
	| {
			readonly status: 'unlocked';
			readonly code: string;
			readonly appPath: AppPath;
			readonly release: ReleaseManifest;
	  }
	/** The code works, but there is no release yet. */
	| { readonly status: 'noRelease'; readonly code: string }
	/** The code was refused, or the lookup failed. */
	| { readonly status: 'failed'; readonly error: DownloadAccessError };

/** The page's access state; one per download page. */
export class DownloadAccess {
	/** The code field's text (bindable). */
	input = $state('');
	#state = $state.raw<DownloadAccessState>({ status: 'locked' });
	#platform = $state<Platform | undefined>();
	#controller: AbortController | undefined;
	readonly #origin: DownloadOrigin;

	constructor(origin: DownloadOrigin) {
		this.#origin = origin;
	}

	/** Where the page is with the code. */
	get state(): DownloadAccessState {
		return this.#state;
	}

	/** The platform the address names (a short link, such as `/apk`), to offer first. */
	get platform(): Platform | undefined {
		return this.#platform;
	}

	/**
	 * Reads the address's fragment once the page is shown, and looks up the code it carries. An
	 * attachment on the code's form, so it runs in the browser: when the address names a platform
	 * without a code (a short link, such as `/apk`), the code field takes the focus, since the
	 * code is what the visitor came to type. Its cleanup aborts a lookup in flight. It reads the
	 * state untracked: it runs once, never again when the state it starts changes.
	 */
	readonly attach = (form: HTMLFormElement): (() => void) => {
		untrack(() => {
			this.readAddress();
			if (this.#platform !== undefined && this.#state.status === 'locked') {
				form.querySelector('input')?.focus();
			}
		});
		return () => {
			this.#controller?.abort();
		};
	};

	/**
	 * Reads the code and the platform the address's fragment carries, and looks up the code. Also
	 * the window's `hashchange` handler: a link opened on the page already shown changes only the
	 * fragment.
	 */
	readonly readAddress = (): void => {
		const fragment = parseDownloadFragment(location.hash);
		this.#platform = fragment.platform;
		if (fragment.code === undefined) return;
		this.input = fragment.code;
		void this.unlock();
	};

	/** Looks up the code in the field. */
	readonly unlock = async (): Promise<void> => {
		this.#controller?.abort();
		const controller = new AbortController();
		this.#controller = controller;
		this.#state = { status: 'checking' };
		const result = await findRelease(this.#origin, this.input, controller.signal);
		// A newer lookup, or leaving the page, aborted this one: the state is no longer its own.
		if (controller.signal.aborted) return;
		if (!result.ok) {
			if (result.error !== 'aborted') this.#state = { status: 'failed', error: result.error };
			return;
		}
		const { code, appPath, release } = result.value;
		this.#state =
			release === undefined
				? { status: 'noRelease', code }
				: { status: 'unlocked', code, appPath, release };
	};
}
