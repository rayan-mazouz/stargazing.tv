/**
 * Prints, as JSON, the verified providers serving the reference titles with the bundled
 * `crush.wasm` (`servingProviders`). `update-crush-wasm.ts` runs it in a new process after
 * writing a new copy, so the new copy is the one imported.
 *
 * @module
 */
import { servingProviders } from './reference-titles.ts';

process.stdout.write(`${JSON.stringify(await servingProviders())}\n`);
