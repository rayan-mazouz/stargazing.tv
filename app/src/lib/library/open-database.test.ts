/**
 * Tests of opening a database: every way IndexedDB can fail to open (missing, `open` throwing, a
 * failed request, an aborted upgrade, an open blocked for too long) is `unavailable`, never an
 * exception or an unhandled rejection, and a connection that opens too late is closed. IndexedDB
 * is faked with the few classes `idb` checks for.
 * @module
 */

import type { DBSchema, IDBPDatabase } from 'idb';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { OPEN_TIMEOUT_MS, openDatabase } from './open-database.ts';

class FakeDatabase extends EventTarget {
	readonly createdStores: string[] = [];
	closed = false;

	createObjectStore(name: string): void {
		this.createdStores.push(name);
	}

	close(): void {
		this.closed = true;
	}
}

class FakeTransaction extends EventTarget {
	readonly #request: FakeOpenRequest;
	aborted = false;

	constructor(request: FakeOpenRequest) {
		super();
		this.#request = request;
	}

	abort(): void {
		if (this.aborted) throw new DOMException('Already aborted.', 'InvalidStateError');
		this.aborted = true;
		this.dispatchEvent(new Event('abort'));
		this.#request.fail(new DOMException('The upgrade was aborted.', 'AbortError'));
	}
}

class FakeOpenRequest extends EventTarget {
	result: FakeDatabase | undefined;
	error: DOMException | undefined;
	transaction: FakeTransaction | undefined;

	upgrade(database: FakeDatabase): void {
		this.result = database;
		this.transaction = new FakeTransaction(this);
		this.dispatchEvent(new Event('upgradeneeded'));
	}

	succeed(database: FakeDatabase): void {
		this.result = database;
		this.transaction = undefined;
		this.dispatchEvent(new Event('success'));
	}

	fail(error: DOMException): void {
		this.result = undefined;
		this.error = error;
		this.dispatchEvent(new Event('error'));
	}
}

/** A type `idb` checks values against, which the opener never meets. */
class Unused {
	readonly unused = true;
}

/** Fakes IndexedDB; `open` returns a new request handed to `onOpen`, or throws `thrown`. */
function fakeIndexedDb(options: {
	readonly onOpen?: (request: FakeOpenRequest) => void;
	readonly thrown?: DOMException;
}): void {
	vi.stubGlobal('IDBRequest', FakeOpenRequest);
	vi.stubGlobal('IDBDatabase', FakeDatabase);
	vi.stubGlobal('IDBTransaction', FakeTransaction);
	vi.stubGlobal('IDBIndex', Unused);
	vi.stubGlobal('IDBObjectStore', Unused);
	vi.stubGlobal('IDBCursor', Unused);
	vi.stubGlobal('indexedDB', {
		open(): FakeOpenRequest {
			if (options.thrown !== undefined) throw options.thrown;
			const request = new FakeOpenRequest();
			options.onOpen?.(request);
			return request;
		}
	});
}

interface TestSchema extends DBSchema {
	records: { key: string; value: unknown };
}

function createStore(database: IDBPDatabase<TestSchema>): void {
	database.createObjectStore('records');
}

beforeEach(() => {
	vi.useFakeTimers();
});

afterEach(() => {
	vi.useRealTimers();
	vi.unstubAllGlobals();
});

describe('openDatabase', () => {
	it('opens the database, creating its stores on first use', async () => {
		const database = new FakeDatabase();
		fakeIndexedDb({
			onOpen: (request) => {
				queueMicrotask(() => {
					request.upgrade(database);
					request.succeed(database);
				});
			}
		});
		const opened = await openDatabase<TestSchema>('test', 1, createStore);
		expect(opened.ok).toBe(true);
		expect(database.createdStores).toEqual(['records']);
	});

	it('is unavailable without IndexedDB', async () => {
		vi.stubGlobal('indexedDB', undefined);
		expect(await openDatabase<TestSchema>('test', 1, createStore)).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('is unavailable when opening throws, as on a blocked profile', async () => {
		fakeIndexedDb({ thrown: new DOMException('blocked', 'SecurityError') });
		expect(await openDatabase<TestSchema>('test', 1, createStore)).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('is unavailable when the open request fails', async () => {
		fakeIndexedDb({
			onOpen: (request) => {
				queueMicrotask(() => {
					request.fail(new DOMException('failed', 'UnknownError'));
				});
			}
		});
		expect(await openDatabase<TestSchema>('test', 1, createStore)).toEqual({
			ok: false,
			error: { kind: 'unavailable' }
		});
	});

	it('aborts the upgrade and is unavailable when a store cannot be created', async () => {
		fakeIndexedDb({
			onOpen: (request) => {
				queueMicrotask(() => {
					request.upgrade(new FakeDatabase());
				});
			}
		});
		const opened = await openDatabase<TestSchema>('test', 1, () => {
			throw new DOMException('full', 'QuotaExceededError');
		});
		expect(opened).toEqual({ ok: false, error: { kind: 'unavailable' } });
	});

	it('is unavailable when the browser already aborted the upgrade a store failed in', async () => {
		let pending: FakeOpenRequest | undefined;
		fakeIndexedDb({
			onOpen: (request) => {
				pending = request;
				queueMicrotask(() => {
					request.upgrade(new FakeDatabase());
				});
			}
		});
		const opened = await openDatabase<TestSchema>('test', 1, () => {
			// The browser aborted the upgrade, so creating a store throws.
			pending?.transaction?.abort();
			throw new DOMException('aborted', 'TransactionInactiveError');
		});
		expect(opened).toEqual({ ok: false, error: { kind: 'unavailable' } });
		expect(pending?.transaction?.aborted).toBe(true);
	});

	it('is unavailable when opening takes too long, and closes a late connection', async () => {
		let pending: FakeOpenRequest | undefined;
		fakeIndexedDb({
			onOpen: (request) => {
				pending = request;
			}
		});
		const opening = openDatabase<TestSchema>('test', 1, createStore);
		await vi.advanceTimersByTimeAsync(OPEN_TIMEOUT_MS - 1);
		let settled = false;
		void opening.then(() => {
			settled = true;
		});
		await vi.advanceTimersByTimeAsync(0);
		expect(settled).toBe(false);
		await vi.advanceTimersByTimeAsync(1);
		expect(await opening).toEqual({ ok: false, error: { kind: 'unavailable' } });

		const late = new FakeDatabase();
		pending?.succeed(late);
		await vi.advanceTimersByTimeAsync(0);
		expect(late.closed).toBe(true);
	});
});
