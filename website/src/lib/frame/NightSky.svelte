<!--
@component
The website's artwork: a night sky behind the top of a page, a nebula of the theme's primary,
accent and info colours (the galaxy of the wordmark), with stars in the dark theme, fading into
the page at its bottom. It holds still: an endless animation over this much of the page cost
slow devices more main-thread time than the motion was worth (measured with Lighthouse's mobile
profile). Decorative: hidden from assistive technology.
-->
<div class="sky pointer-events-none absolute inset-0 -z-10 overflow-hidden" aria-hidden="true">
	<div class="nebula"></div>
	<div class="stars opacity-0 dark:opacity-70"></div>
</div>

<style>
	.sky {
		/* A mask reads alpha only: any opaque colour draws the fully visible part. */
		mask-image: linear-gradient(to bottom, currentColor 35%, transparent 90%);
	}

	.nebula {
		position: absolute;
		inset: 0;
		background:
			radial-gradient(
				ellipse 40% 34% at 22% 32%,
				color-mix(in oklab, var(--color-primary) 38%, transparent),
				transparent 70%
			),
			radial-gradient(
				ellipse 36% 30% at 78% 22%,
				color-mix(in oklab, var(--color-accent) 32%, transparent),
				transparent 70%
			),
			radial-gradient(
				ellipse 46% 32% at 58% 62%,
				color-mix(in oklab, var(--color-info) 24%, transparent),
				transparent 72%
			);
	}

	.stars {
		position: absolute;
		inset: 0;
		background-image:
			radial-gradient(1px 1px at 8% 14%, var(--color-fg), transparent),
			radial-gradient(1px 1px at 23% 61%, var(--color-fg), transparent),
			radial-gradient(1.5px 1.5px at 37% 27%, var(--color-fg), transparent),
			radial-gradient(1px 1px at 49% 83%, var(--color-fg), transparent),
			radial-gradient(1px 1px at 58% 9%, var(--color-fg), transparent),
			radial-gradient(1.5px 1.5px at 71% 47%, var(--color-fg), transparent),
			radial-gradient(1px 1px at 84% 76%, var(--color-fg), transparent),
			radial-gradient(1px 1px at 93% 21%, var(--color-fg), transparent);
		background-size: 420px 320px;
	}
</style>
