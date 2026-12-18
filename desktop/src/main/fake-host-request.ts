/**
 * Fakes of Electron's request to a stream host (`ClientRequest`) and of its response message
 * (`IncomingMessage`), for the stream proxy's tests. They behave as Electron's do: aborting a
 * request emits `abort` on the next tick and destroys its response message without an error.
 * @module
 */

import { EventEmitter } from 'node:events';
import { Readable } from 'node:stream';

/** A response message, whose body the test pushes. */
export class FakeMessage extends Readable {
	readonly statusCode: number;
	readonly headers: Readonly<Record<string, string | string[]>>;

	constructor(statusCode = 200, headers: Readonly<Record<string, string | string[]>> = {}) {
		super({
			read() {
				// The test pushes the body.
			}
		});
		this.statusCode = statusCode;
		this.headers = headers;
	}
}

/** A request to a host, answered by the test. */
export class FakeRequest extends EventEmitter {
	aborts = 0;
	sent = false;
	/** The body the request was sent with, if any. */
	body: string | undefined;
	private message: FakeMessage | undefined;

	abort(): void {
		if (this.aborts === 0) {
			process.nextTick(() => {
				this.emit('abort');
			});
		}
		this.aborts++;
		this.message?.destroy();
	}

	end(body?: string): void {
		this.sent = true;
		this.body = body;
	}

	/** Answers with `message` as the host's response. */
	respond(message: FakeMessage): void {
		this.message = message;
		this.emit('response', message);
	}
}
