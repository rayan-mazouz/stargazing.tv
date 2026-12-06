<!--
@component
The stargazing.tv wordmark: the name in the app's typeface, with ".tv" filled with a galaxy (a
nebula of the theme's primary, accent and info colours), so it follows the theme in effect.
It is text, so its accessible name is the name itself.
-->
<script lang="ts">
	import { m } from '#lib/i18n/messages/messages.js';
</script>

<span class="text-2xl font-bold tracking-tight text-fg">
	{m.brand_name()}<span class="galaxy">{m.brand_domain()}</span>
</span>

<style>
	.galaxy {
		background:
			radial-gradient(ellipse 70% 90% at 20% 75%, var(--color-info), transparent 70%),
			radial-gradient(ellipse 60% 80% at 85% 30%, var(--color-accent), transparent 75%),
			linear-gradient(115deg, var(--color-primary), var(--color-accent));
		background-clip: text;
		color: transparent;
	}
</style>
