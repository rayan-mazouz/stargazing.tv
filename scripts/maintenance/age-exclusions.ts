/**
 * The exceptions to the 7-day minimum release age (`minimumReleaseAgeExclude` in
 * `pnpm-workspace.yaml`), read and rewritten as text so their comments stay: each group of
 * entries carries the comment that gives its reason (AGENTS.md, Daily maintenance). Daily
 * maintenance removes the entries whose version has turned 7 days old, and gives the versions
 * `pnpm audit --fix update` lets through a group of their own, commented with the advisories.
 * @module
 */

/** One entry of the list: a package and, when the entry names one, its version. */
export interface AgeExclusion {
	/** The entry as written in the list, quotes removed (`@scope/name@1.2.3`, `horizon-*`). */
	readonly entry: string;
	readonly name: string;
	readonly version: string | undefined;
}

/** Entries sharing one comment: the comment's lines (without `# `) and the entries after it. */
interface ExclusionGroup {
	readonly comment: readonly string[];
	readonly entries: readonly AgeExclusion[];
}

/** The list's parsed groups, with the lines before and after it. */
interface ExclusionList {
	readonly before: readonly string[];
	readonly groups: readonly ExclusionGroup[];
	readonly after: readonly string[];
}

const LIST_KEY = 'minimumReleaseAgeExclude:';
const COMMENT_LINE = /^ {2}# ?(.*)$/;
const ENTRY_LINE = /^ {2}- (?:'([^']+)'|"([^"]+)"|(\S+))\s*$/;

/** Every entry of the list, in order. */
export function listAgeExclusions(workspace: string): readonly AgeExclusion[] {
	return parseList(workspace).groups.flatMap((group) => group.entries);
}

/**
 * The workspace file without the given entries. A comment whose entries are all removed goes
 * with them; the list's key goes when nothing is left in it.
 */
export function removeAgeExclusions(workspace: string, removed: ReadonlySet<string>): string {
	const list = parseList(workspace);
	const groups = list.groups
		.map((group) => ({
			comment: group.comment,
			entries: group.entries.filter((exclusion) => !removed.has(exclusion.entry))
		}))
		.filter((group) => group.entries.length > 0);
	return serialize({ ...list, groups });
}

/**
 * The workspace file with `entries` moved to a group of their own at the end of the list, under
 * `comment` (one line).
 */
export function regroupAgeExclusions(
	workspace: string,
	entries: ReadonlySet<string>,
	comment: string
): string {
	const list = parseList(removeAgeExclusions(workspace, entries));
	const group = { comment: [comment], entries: [...entries].map(parseEntry) };
	return serialize({ ...list, groups: [...list.groups, group] });
}

function parseList(workspace: string): ExclusionList {
	const lines = workspace.split('\n');
	const start = lines.indexOf(LIST_KEY);
	if (start === -1) return { before: lines, groups: [], after: [] };
	let end = start + 1;
	const groups: { comment: string[]; entries: AgeExclusion[] }[] = [];
	let current: { comment: string[]; entries: AgeExclusion[] } | undefined;
	for (; end < lines.length; end++) {
		const line = lines[end] ?? '';
		const comment = COMMENT_LINE.exec(line);
		if (comment !== null) {
			if (current === undefined || current.entries.length > 0) {
				current = { comment: [], entries: [] };
				groups.push(current);
			}
			current.comment.push(comment[1] ?? '');
			continue;
		}
		const entry = ENTRY_LINE.exec(line);
		if (entry === null) break;
		if (current === undefined) {
			current = { comment: [], entries: [] };
			groups.push(current);
		}
		current.entries.push(parseEntry(entry[1] ?? entry[2] ?? entry[3] ?? ''));
	}
	return { before: lines.slice(0, start), groups, after: lines.slice(end) };
}

function parseEntry(entry: string): AgeExclusion {
	const at = entry.lastIndexOf('@');
	if (at <= 0) return { entry, name: entry, version: undefined };
	return { entry, name: entry.slice(0, at), version: entry.slice(at + 1) };
}

function serialize(list: ExclusionList): string {
	const groups = list.groups.filter((group) => group.entries.length > 0);
	if (groups.length === 0)
		return [...withoutTrailingComment(list.before), ...list.after].join('\n');
	const body = groups.flatMap((group) => [
		...group.comment.map((line) => (line === '' ? '  #' : `  # ${line}`)),
		...group.entries.map((exclusion) => `  - ${quote(exclusion.entry)}`)
	]);
	return [...list.before, LIST_KEY, ...body, ...list.after].join('\n');
}

/** `lines` without the comment that ends them: the list's own, which goes with the list. */
function withoutTrailingComment(lines: readonly string[]): readonly string[] {
	let end = lines.length;
	while (end > 0 && (lines[end - 1] ?? '').startsWith('#')) end--;
	return lines.slice(0, end);
}

/** YAML needs quotes around a value starting with `@`. */
function quote(entry: string): string {
	return entry.startsWith('@') ? `'${entry}'` : entry;
}
