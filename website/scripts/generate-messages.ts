/**
 * Compiles the message catalogs (`messages/en.json`, `messages/fr.json`) into
 * `src/lib/i18n/messages/` with Paraglide, using the same options as the Vite plugin. Run by
 * `just generate`, before lint and type checks, so a fresh checkout can be checked without a
 * build first.
 * @module
 */

import { compile } from '@inlang/paraglide-js';
import { messageCompilerOptions } from '../i18n.config.ts';

await compile({ ...messageCompilerOptions, strategy: [...messageCompilerOptions.strategy] });
