/**
 * ESLint configuration for the whole repository: `typescript-eslint`'s strict and stylistic
 * type-checked presets, `eslint-plugin-svelte`, and the project's own restrictions from AGENTS.md
 * (no type assertions but `as const`, no `enum` or `namespace`, exhaustive switches, no
 * `console`, no deprecated SvelteKit modules, no `innerHTML`, `eval` or `keyCode`). Prettier owns
 * formatting, so its conflicting rules are off. Warnings fail the run (`--max-warnings 0`).
 * @module
 */

import js from '@eslint/js';
import prettier from 'eslint-config-prettier';
import svelte from 'eslint-plugin-svelte';
import { defineConfig, globalIgnores } from 'eslint/config';
import globals from 'globals';
import ts from 'typescript-eslint';

/** Syntax the project bans everywhere, with the reason shown to whoever hits it. */
const restrictedSyntax = [
	{ selector: 'TSEnumDeclaration', message: 'Use a union of string literals instead of an enum.' },
	{
		selector: 'TSModuleDeclaration[kind="namespace"]',
		message: 'Use modules instead of a namespace.'
	},
	{
		selector:
			'AssignmentExpression > MemberExpression.left[property.name=/^(innerHTML|outerHTML)$/]',
		message: 'Never write HTML from strings; render text through Svelte.'
	},
	{
		selector: 'CallExpression[callee.property.name="insertAdjacentHTML"]',
		message: 'Never write HTML from strings; render text through Svelte.'
	},
	{
		selector: 'MemberExpression[property.name=/^(keyCode|which|charCode)$/]',
		message: 'Match keys with KeyboardEvent.key, through the input module.'
	},
	{
		selector: 'MemberExpression[object.name="Math"][property.name="random"]',
		message: 'Use crypto.getRandomValues or crypto.randomUUID.'
	}
];

export default defineConfig(
	globalIgnores([
		'**/node_modules/',
		'**/build/',
		'**/.svelte-kit/',
		'app/build-e2e/',
		'app/.svelte-kit-e2e/',
		'**/.wrangler/',
		'app/src/lib/i18n/messages/',
		'app/project.inlang/',
		'website/src/lib/i18n/messages/',
		'website/project.inlang/',
		'app/android/app/src/main/assets/',
		'app/android/capacitor-cordova-android-plugins/',
		'desktop/dist/',
		'desktop/dist-e2e/',
		'desktop/release/',
		'test-results/',
		'playwright-report/',
		'.lighthouse/',
		'.agent/',
		// The signing material: keys, certificates and their passwords, never rewritten.
		'signing/',
		'backend/worker-configuration.d.ts'
	]),
	{ linterOptions: { reportUnusedDisableDirectives: 'error' } },
	js.configs.recommended,
	ts.configs.strictTypeChecked,
	ts.configs.stylisticTypeChecked,
	svelte.configs.recommended,
	prettier,
	svelte.configs.prettier,
	{
		languageOptions: {
			parserOptions: { projectService: true, tsconfigRootDir: import.meta.dirname }
		}
	},
	{
		files: ['**/*.svelte', '**/*.svelte.ts'],
		languageOptions: {
			parserOptions: { extraFileExtensions: ['.svelte'], parser: ts.parser }
		}
	},
	{
		files: ['app/src/**', 'app/tests/**', 'website/src/**', 'website/tests/**'],
		languageOptions: { globals: globals.browser }
	},
	{
		files: [
			'scripts/**',
			'*.config.{js,ts}',
			'app/*.config.{js,ts}',
			'app/src/env.ts',
			'packages/*/scripts/**',
			'packages/*/tests/**',
			'website/scripts/**',
			'website/*.config.{js,ts}',
			'website/src/env.ts',
			'packages/*/*.config.ts',
			'app/tests/global-setup.ts',
			'desktop/**'
		],
		languageOptions: { globals: globals.node }
	},
	{
		rules: {
			// TypeScript checks undefined names itself; see typescript-eslint's FAQ.
			'no-undef': 'off',
			'no-console': 'error',
			'no-eval': 'error',
			'no-implied-eval': 'off',
			'@typescript-eslint/no-implied-eval': 'error',
			'no-new-func': 'error',
			'no-var': 'error',
			'prefer-const': 'error',
			eqeqeq: ['error', 'always'],
			'no-restricted-syntax': ['error', ...restrictedSyntax],
			'no-restricted-imports': [
				'error',
				{
					paths: [
						{ name: '$app/stores', message: 'Read page state from $app/state.' },
						{ name: '$app/environment', message: 'Use $app/env.' }
					],
					patterns: [{ group: ['$env/*'], message: 'Use $app/env/public, declared in src/env.ts.' }]
				}
			],
			'@typescript-eslint/consistent-type-assertions': ['error', { assertionStyle: 'never' }],
			'@typescript-eslint/no-non-null-assertion': 'error',
			'@typescript-eslint/switch-exhaustiveness-check': [
				'error',
				{ considerDefaultExhaustiveForUnions: false, requireDefaultForNonUnion: true }
			],
			'@typescript-eslint/consistent-type-imports': 'error',
			'@typescript-eslint/explicit-module-boundary-types': 'error',
			'@typescript-eslint/prefer-readonly': 'error',
			'svelte/block-lang': ['error', { script: 'ts', style: null }],
			'svelte/button-has-type': 'error',
			'svelte/no-at-html-tags': 'error',
			'svelte/no-target-blank': 'error',
			'svelte/require-each-key': 'error',
			'svelte/prefer-class-directive': 'off',
			'svelte/no-useless-mustaches': 'error'
		}
	},
	{
		// The website's internal links are SvelteKit's `resolve()` under the page's language prefix
		// (`localizedPath` in `website/src/lib/frame/links.ts`), which the rule can't follow; its
		// other links leave the website (downloads, the desktop app's `stargazing://` link).
		files: ['website/src/**/*.svelte'],
		rules: { 'svelte/no-navigation-without-resolve': ['error', { ignoreLinks: true }] }
	},
	{
		// Svelte compiles each component to a module whose default export is the component, so the
		// "named exports only" rule applies to TypeScript modules.
		files: ['**/*.ts', '**/*.js'],
		ignores: [
			'*.config.{js,ts}',
			'app/*.config.{js,ts}',
			'website/*.config.{js,ts}',
			'packages/*/*.config.ts',
			'app/tests/global-setup.ts',
			'desktop/*.config.ts',
			'backend/*.config.ts',
			'backend/src/index.ts',
			'app/src/routes/**',
			'website/src/routes/**'
		],
		rules: {
			'no-restricted-exports': ['error', { restrictDefaultExports: { direct: true, named: true } }]
		}
	},
	{
		// Svelte's own rule understands runes: `let` destructuring of `$props()` is the convention.
		files: ['**/*.svelte'],
		rules: { 'prefer-const': 'off', 'svelte/prefer-const': 'error' }
	},
	{
		// SvelteKit declares its app types in `namespace App`, inside `declare global`.
		files: ['app/src/app.d.ts', 'website/src/app.d.ts'],
		rules: { '@typescript-eslint/no-namespace': 'off', 'no-restricted-syntax': 'off' }
	},
	{
		// Classic scripts the page loads before the app (no module, no TypeScript project).
		files: ['app/static/**/*.js', 'website/static/**/*.js'],
		extends: [ts.configs.disableTypeChecked],
		rules: { '@typescript-eslint/no-implied-eval': 'off' },
		languageOptions: { sourceType: 'script', globals: globals.browser }
	}
);
