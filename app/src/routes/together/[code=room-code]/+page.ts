/**
 * An invite link's page: the room's code, validated by its matcher (canonical, as invite links
 * carry it); any other code shows the not-found page.
 * @module
 */

import type { PageLoad } from './$types';

export const load: PageLoad = ({ params }) => ({ code: params.code });
