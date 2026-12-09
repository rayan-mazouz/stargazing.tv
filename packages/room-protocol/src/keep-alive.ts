/**
 * The room socket's keep-alive: a fixed string outside the protocol (exempt from its schemas and
 * never counted as an invalid message, on either side), answered by the Durable Object's
 * WebSocket auto-response without waking the room. The room counts a participant present while
 * its keep-alives arrive.
 *
 * The interval and the timeout keep a wide margin for hidden windows: Chromium (Electron
 * included) runs a hidden page's timers at most once a minute after a few minutes, so a
 * keep-alive every {@link KEEP_ALIVE_INTERVAL_MS} still arrives at least once a minute, well
 * within {@link PRESENCE_TIMEOUT_MS}.
 * @module
 */

/** What a participant sends to say it is still there. */
export const KEEP_ALIVE_MESSAGE = 'ping';

/** What the room answers, without running any code of ours. */
export const KEEP_ALIVE_REPLY = 'pong';

/** How often a participant sends {@link KEEP_ALIVE_MESSAGE}. */
export const KEEP_ALIVE_INTERVAL_MS = 20_000;

/**
 * How long without a keep-alive before the room counts a participant gone and frees its place.
 * Over a minute, with margin, for the throttled timers of hidden windows (see above).
 */
export const PRESENCE_TIMEOUT_MS = 90_000;
