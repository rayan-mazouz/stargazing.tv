/**
 * Reads a variable of a project's production configuration (`app/.env.production`,
 * `website/.env.production`), for the deploy and release scripts, which run outside Vite.
 * @module
 */

import { readFileSync } from 'node:fs';

/** A project whose production configuration the scripts read. */
export type ConfiguredProject = 'app' | 'website';

/**
 * The value of `name` in the `.env.production` of `project`.
 *
 * @throws {Error} When the file doesn't set it.
 */
export function productionVariable(project: ConfiguredProject, name: string): string {
	const configuration = readFileSync(
		new URL(`../${project}/.env.production`, import.meta.url),
		'utf8'
	);
	const match = new RegExp(`^${name}=(.+)$`, 'm').exec(configuration);
	if (match?.[1] === undefined)
		throw new Error(`${name} is missing from ${project}/.env.production`);
	return match[1].trim();
}
