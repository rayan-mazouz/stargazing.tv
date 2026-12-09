<!--
@component
The storage notice's "Clear the library" button and its confirmation, apart from the notice so
the dialog's code loads only when the library's stored data couldn't be read.
-->
<script lang="ts">
	import { AlertDialog, buttonVariants } from 'horizon-design';
	import { m } from '#lib/i18n/messages/messages.js';
	import { getLibrary } from '#lib/library/library-state.svelte.ts';

	const library = getLibrary();
</script>

<AlertDialog
	title={m.settings_clear_library_title()}
	description={m.settings_clear_library_description()}
	cancelLabel={m.action_cancel()}
	actionLabel={m.settings_clear_library_action()}
	triggerClass={buttonVariants({ variant: 'tint', size: 'md' })}
	onAction={() => {
		library.clear();
	}}
>
	{#snippet trigger()}{m.settings_clear_library()}{/snippet}
</AlertDialog>
