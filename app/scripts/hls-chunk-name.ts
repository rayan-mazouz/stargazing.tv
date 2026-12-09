/**
 * The name of hls.js's chunk in the app's build: the build puts hls.js in a chunk of its own
 * under this name, and the bundle budget check finds it by that name in the Vite manifest, to
 * give it its own budget (`docs/architecture/performance.md`).
 * @module
 */

export const HLS_CHUNK_NAME = 'hls';
