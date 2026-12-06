/**
 * The CineSrc player's origin. The player is a cross-origin iframe, the only third-party code
 * that runs in the app: the content security policy allows framing this origin only, and every
 * message to or from the player is checked against it.
 * @module
 */

/** The origin the player iframe is loaded from, messages are accepted from and posted to. */
export const PLAYER_ORIGIN = 'https://cinesrc.st';
