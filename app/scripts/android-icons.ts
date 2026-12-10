/**
 * Writes the Android app's icons as vector drawables, from the Mingcute set the app's interface
 * uses (`@iconify-json/mingcute`): the buttons of the picture-in-picture window (play, pause,
 * back and forward by each seek step, and the next episode), the same icons as the player's
 * controls. They are drawn in
 * the dark theme's foreground colour (horizon-design's tokens): the system shows them over the
 * picture's dark scrim. Called by `generate-artwork.ts`; the outputs, under
 * `android/app/src/main/res/drawable/`, are committed.
 * @module
 */

import { readFileSync, writeFileSync } from 'node:fs';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { tokenValues } from 'horizon-design/tokens';
import * as v from 'valibot';

const DRAWABLES = new URL('../android/app/src/main/res/drawable/', import.meta.url);

/** Each drawable's name, and the Mingcute icon it draws. */
const ICONS: readonly (readonly [string, string])[] = [
	['picture_in_picture_play', 'play-fill'],
	['picture_in_picture_pause', 'pause-fill'],
	['picture_in_picture_next_episode', 'skip-forward-fill'],
	...[5, 10, 15, 30].flatMap(
		(seconds) =>
			[
				[
					`picture_in_picture_backward_${String(seconds)}`,
					`rewind-backward-${String(seconds)}-line`
				],
				[`picture_in_picture_forward_${String(seconds)}`, `rewind-forward-${String(seconds)}-line`]
			] as const
	)
];

/** The icon set: each icon's SVG body, on the set's viewport. */
const IconSetSchema = v.object({
	width: v.number(),
	height: v.number(),
	icons: v.record(v.string(), v.object({ body: v.string() }))
});

type IconSet = v.InferOutput<typeof IconSetSchema>;

function readIconSet(): IconSet {
	const path = createRequire(import.meta.url).resolve('@iconify-json/mingcute/icons.json');
	return v.parse(IconSetSchema, JSON.parse(readFileSync(path, 'utf8')));
}

/**
 * The path data of an icon's body, which must be one or more paths filled with the current
 * colour: anything else (strokes, groups, other shapes) would need converting this doesn't do.
 */
function pathData(name: string, body: string): readonly string[] {
	const paths = [...body.matchAll(/<path fill="currentColor" d="([^"]+)"\/>/g)];
	const rest = body.replaceAll(/<path fill="currentColor" d="[^"]+"\/>/g, '');
	if (paths.length === 0 || rest !== '') throw new Error(`Mingcute's ${name} isn't plain paths`);
	return paths.map(([, data]) => data ?? '');
}

/** The vector drawable of `name`. */
function drawable(set: IconSet, name: string, color: string): string {
	const icon = set.icons[name];
	if (icon === undefined) throw new Error(`Mingcute has no ${name}`);
	const paths = pathData(name, icon.body)
		.map((data) => `    <path android:fillColor="${color}" android:pathData="${data}" />`)
		.join('\n');
	return `<?xml version="1.0" encoding="utf-8"?>
<!-- Mingcute's ${name}, written by app/scripts/android-icons.ts. -->
<vector xmlns:android="http://schemas.android.com/apk/res/android"
    android:width="24dp"
    android:height="24dp"
    android:viewportWidth="${String(set.width)}"
    android:viewportHeight="${String(set.height)}">
${paths}
</vector>
`;
}

/** Writes every icon's drawable. */
export function writeAndroidIcons(): void {
	const set = readIconSet();
	const color = tokenValues.dark.fg.hex;
	for (const [file, name] of ICONS) {
		writeFileSync(fileURLToPath(new URL(`${file}.xml`, DRAWABLES)), drawable(set, name, color));
	}
}
