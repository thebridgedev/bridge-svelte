<!--
  The passkey icon on the "Sign in with a passkey" button: FIDO Alliance's passkey icon, mark A, unchanged (TBP-1284). The
  passkey icon is a trademark of FIDO Alliance, Inc. (provider-logos/SOURCES.md in the repository). Not exported.

  - The colour mark (black person, gold key) where the button's text is dark, FIDO's reverse mark (white person, gold key)
    where it is light: a dark scheme, or a primary button with light text. Never recoloured.
  - FIDO's file has its own clear space around the mark; the negative margins put the mark itself where the other buttons'
    icons sit, without cropping the file.
-->
<script lang="ts">
  import { isDarkColour } from '../../core/provider-buttons.js';
  import markA from './logos/fido-passkey-mark-a.png';
  import markAReverse from './logos/fido-passkey-mark-a-reverse.png';

  let img = $state<HTMLImageElement | undefined>(undefined);
  /** The button's text is light: FIDO's reverse mark. Dark text until the browser says. */
  let lightText = $state(false);

  $effect(() => {
    const at = img;
    if (at === undefined) return;
    const read = () => {
      const button = at.closest('button') ?? at.parentElement ?? at;
      const dark = isDarkColour(getComputedStyle(button).color);
      lightText = dark === false;
    };
    read();
    // A theme's CSS may arrive after the first paint, and the person's light or dark setting can change.
    const frame = requestAnimationFrame(read);
    const scheme = typeof window.matchMedia === 'function' ? window.matchMedia('(prefers-color-scheme: dark)') : null;
    scheme?.addEventListener?.('change', read);
    return () => {
      cancelAnimationFrame(frame);
      scheme?.removeEventListener?.('change', read);
    };
  });
</script>

<img
  class="bridge-way-icon bridge-passkey-icon"
  src={lightText ? markAReverse : markA}
  alt=""
  width="26"
  height="26"
  data-bridge-passkey-icon={lightText ? 'reverse' : 'colour'}
  bind:this={img}
/>
