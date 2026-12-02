<!--
  What blocks a field, said under it in plain words (TBP-1085): our own message, never the browser's bubble. The field points
  at it with `aria-describedby="{id}"` and `aria-invalid`. Nothing is drawn when there is no message.
-->
<script lang="ts">
  interface Props extends Record<`data-${string}`, unknown> {
    /** The id the field's aria-describedby names. */
    id: string;
    /** The field's name, for tests and styling (`data-bridge-field-error`). */
    field: string;
    message: string | null | undefined;
  }

  /** Other `data-` attributes go on the message, e.g. a component's own hook for its error. */
  let { id, field, message, ...rest }: Props = $props();
</script>

{#if message}
  <p class="bridge-field-error" {id} role="alert" data-bridge-field-error={field} {...rest}>{message}</p>
{/if}
