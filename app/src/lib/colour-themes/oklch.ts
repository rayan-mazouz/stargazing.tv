/**
 * OKLCH colours, as the colour themes write them: reading their lightness, chroma, hue and
 * optional opacity, converting them to sRGB through OKLab (Björn Ottosson's matrices), and WCAG's
 * relative luminance and contrast ratio, so the themes' contrast is checked from their own values
 * and their colours reach what takes only `#rrggbb` (Electron's window, `theme-color`).
 * @module
 */

/** A colour in OKLCH: lightness from 0 to 1, chroma, hue in degrees, and its opacity. */
export interface Oklch {
	readonly lightness: number;
	readonly chroma: number;
	readonly hue: number;
	readonly alpha: number;
}

/** A colour's linear sRGB channels; a channel outside 0 to 1 is outside sRGB. */
type LinearRgb = readonly [red: number, green: number, blue: number];

const NUMBER = String.raw`(\d+(?:\.\d+)?)`;
const OKLCH_PATTERN = new RegExp(
	String.raw`^oklch\(${NUMBER} ${NUMBER} ${NUMBER}(?: / ${NUMBER})?\)$`
);

/** How far a channel may stray outside sRGB from the values' rounding. */
const GAMUT_TOLERANCE = 1e-4;

/** The colour `text` writes, or `undefined` when it isn't an OKLCH colour of that form. */
export function parseOklch(text: string): Oklch | undefined {
	const match = OKLCH_PATTERN.exec(text.trim());
	if (match === null) return undefined;
	const [, lightness, chroma, hue, alpha] = match;
	if (lightness === undefined || chroma === undefined || hue === undefined) return undefined;
	return {
		lightness: Number(lightness),
		chroma: Number(chroma),
		hue: Number(hue),
		alpha: alpha === undefined ? 1 : Number(alpha)
	};
}

function linearRgb({ lightness, chroma, hue }: Oklch): LinearRgb {
	const angle = (hue * Math.PI) / 180;
	const a = chroma * Math.cos(angle);
	const b = chroma * Math.sin(angle);
	const long = (lightness + 0.3963377774 * a + 0.2158037573 * b) ** 3;
	const medium = (lightness - 0.1055613458 * a - 0.0638541728 * b) ** 3;
	const short = (lightness - 0.0894841775 * a - 1.291485548 * b) ** 3;
	return [
		4.0767416621 * long - 3.3077115913 * medium + 0.2309699292 * short,
		-1.2684380046 * long + 2.6097574011 * medium - 0.3413193965 * short,
		-0.0041960863 * long - 0.7034186147 * medium + 1.707614701 * short
	];
}

const clamp = (channel: number): number => Math.min(1, Math.max(0, channel));

/** Whether `colour` lies inside sRGB, so every screen shows it as written. */
export function isInSrgb(colour: Oklch): boolean {
	return linearRgb(colour).every(
		(channel) => channel >= -GAMUT_TOLERANCE && channel <= 1 + GAMUT_TOLERANCE
	);
}

/** `colour` as `#rrggbb`, its opacity left out. */
export function toHex(colour: Oklch): string {
	return `#${linearRgb(colour)
		.map((channel) => {
			const linear = clamp(channel);
			const encoded = linear <= 0.0031308 ? 12.92 * linear : 1.055 * linear ** (1 / 2.4) - 0.055;
			return Math.round(encoded * 255)
				.toString(16)
				.padStart(2, '0');
		})
		.join('')}`;
}

/** WCAG's relative luminance of `colour`, from 0 (black) to 1 (white). */
export function relativeLuminance(colour: Oklch): number {
	const [red, green, blue] = linearRgb(colour);
	return 0.2126 * clamp(red) + 0.7152 * clamp(green) + 0.0722 * clamp(blue);
}

/** WCAG's contrast ratio between two opaque colours, from 1 to 21. */
export function contrastRatio(first: Oklch, second: Oklch): number {
	const one = relativeLuminance(first);
	const other = relativeLuminance(second);
	return (Math.max(one, other) + 0.05) / (Math.min(one, other) + 0.05);
}
