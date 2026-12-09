/**
 * The device id (AGENTS.md, Backups): 8 random characters drawn once per installation and kept
 * with the device's backup settings. It keeps the backups of several devices sharing a folder
 * apart, and rotation deletes only the backups that carry this device's id. It identifies nothing
 * else: a reinstall draws a new one.
 * @module
 */

import { DEVICE_ID_ALPHABET, DEVICE_ID_LENGTH } from '@stargazing/bridge/backup-names';
import * as v from 'valibot';

/** A device id's shape: the alphabet holds letters and digits only, safe in a character class. */
const DEVICE_ID_PATTERN = new RegExp(`^[${DEVICE_ID_ALPHABET}]{${String(DEVICE_ID_LENGTH)}}$`);

/** Validates a device id: {@link DEVICE_ID_LENGTH} characters of {@link DEVICE_ID_ALPHABET}. */
export const deviceIdSchema = v.pipe(v.string(), v.regex(DEVICE_ID_PATTERN), v.brand('DeviceId'));

/** A device id. */
export type DeviceId = v.InferOutput<typeof deviceIdSchema>;

/** Fills `bytes` with random values: `crypto.getRandomValues`, or a fixed source in tests. */
export type RandomBytes = (bytes: Uint8Array<ArrayBuffer>) => void;

/** The system's cryptographically secure randomness. */
export const systemRandom: RandomBytes = (bytes) => {
	crypto.getRandomValues(bytes);
};

/**
 * A new device id. The alphabet has 32 characters, so each random byte's low five bits pick one
 * without bias.
 */
export function newDeviceId(random: RandomBytes = systemRandom): DeviceId {
	const bytes = new Uint8Array(DEVICE_ID_LENGTH);
	random(bytes);
	const text = [...bytes].map((byte) => DEVICE_ID_ALPHABET.charAt(byte & 31)).join('');
	return v.parse(deviceIdSchema, text);
}
