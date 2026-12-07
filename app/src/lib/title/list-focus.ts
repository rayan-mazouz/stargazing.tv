/**
 * How spatial navigation treats a paged list's end: while its next page is on its way, down
 * stays in the list, so focus waits for the titles still to come rather than jumping past them.
 * A list that is complete, or whose page failed, lets focus leave.
 * @module
 */

import type { ListItem } from '#lib/catalog/list-cursor.ts';
import type { PagedList } from './paged-list.svelte.ts';

/** Whether down stays in `list`'s grid. */
export function blocksDown(list: PagedList<ListItem>): boolean {
	return list.status.kind === 'idle' || list.status.kind === 'loading';
}
