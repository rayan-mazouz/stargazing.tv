<!--
@component
The colour of the browser's interface around the page (`theme-color`): horizon-design's
background of the theme in effect. While the theme follows the system, one tag per system theme,
which the browser picks from on its own (and which prerendered pages carry, for the first paint);
once the visitor chooses a theme, that theme's colour alone.
-->
<script lang="ts">
	import { theme } from 'horizon-design';
	import { tokenValues } from 'horizon-design/tokens';
</script>

<svelte:head>
	{#if theme.mode === 'system'}
		<meta
			name="theme-color"
			media="(prefers-color-scheme: dark)"
			content={tokenValues.dark.background.hex}
		/>
		<meta
			name="theme-color"
			media="(prefers-color-scheme: light)"
			content={tokenValues.light.background.hex}
		/>
	{:else}
		<meta name="theme-color" content={tokenValues[theme.resolved].background.hex} />
	{/if}
</svelte:head>
