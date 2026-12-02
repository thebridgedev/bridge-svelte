/**
 * Our own checks on a form, in place of the browser's (TBP-1085, TBP-1103). Every Bridge form sets `novalidate`: the browser's
 * own bubble ("Please fill out this field") never shows, and the submit button never waits greyed out for a field to be
 * filled. Pressed (a click or Enter), the form reads what its fields hold, says under each field what blocks it, and moves
 * the cursor to the first one; nothing is sent until every field is right. Bridge checks everything again when it is sent.
 */

/** The problems of a form, by field name: a short message for each field that blocks it. */
export type FieldProblems = Record<string, string>;

/**
 * What a field holds now, read from the form itself. A browser that fills saved details in by itself (Chrome, as a page
 * loads) may not tell the page until the person presses a key, so a bound value can still be empty when Enter is pressed.
 * Null when the form has no such field.
 */
export function fieldValue(form: HTMLFormElement | null | undefined, name: string): string | null {
  const field = form?.elements.namedItem(name);
  if (field === null || field === undefined) return null;
  return 'value' in field && typeof field.value === 'string' ? field.value : null;
}

/** A plain check of an email address's shape (something@something.something). Bridge checks it again when it is sent. */
export function looksLikeEmail(value: string): boolean {
  return /^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(value.trim());
}

/**
 * Moves the cursor to the first field, in the form's own order, that has a problem. Answers whether there was one: false means
 * the form may be sent.
 */
export function focusFirstProblem(form: HTMLFormElement | null | undefined, problems: FieldProblems): boolean {
  const names = Object.keys(problems);
  if (names.length === 0) return false;
  if (form) {
    const first = Array.from(form.elements).find((element) => names.includes((element as HTMLInputElement).name));
    (first as HTMLElement | undefined)?.focus();
  }
  return true;
}

/**
 * Keeps only what a whole number may hold, as it is typed or pasted: digits, and a leading minus when negatives are allowed.
 * Used with `inputmode="numeric"` (the phone's number keypad) on a text field, never `type="number"` (its spinner).
 */
export function wholeNumberOnly(value: string, allowNegative = false): string {
  const digits = value.replace(/[^0-9]/g, '');
  return allowNegative && value.trim().startsWith('-') ? `-${digits}` : digits;
}

/** The same for a number with decimals: digits, one decimal point (a comma typed is taken as one), and a leading minus. */
export function decimalOnly(value: string, allowNegative = false): string {
  const normalised = value.replace(/,/g, '.');
  const [whole = '', ...rest] = normalised.replace(/[^0-9.]/g, '').split('.');
  const number = rest.length > 0 ? `${whole}.${rest.join('')}` : whole;
  return allowNegative && value.trim().startsWith('-') ? `-${number}` : number;
}

/**
 * Enter shows what a click shows: the form's submit button is drawn pressed for a moment (`data-bridge-pressed`), then the
 * form's own busy state ("Signing in…" with a spinner) takes over while it is sent.
 */
export function showPressed(form: HTMLFormElement | null | undefined): void {
  const button = form?.querySelector<HTMLButtonElement>('button[type="submit"]');
  if (!button) return;
  button.setAttribute('data-bridge-pressed', '');
  setTimeout(() => button.removeAttribute('data-bridge-pressed'), 150);
}

/**
 * Keeps a text field to numbers as they are typed or pasted (TBP-1085): a Svelte action for `<input inputmode="numeric">`
 * (or "decimal"). The field's value is cleaned in place and the page told again, so `bind:value` only ever holds numbers.
 */
export function numbersOnly(node: HTMLInputElement, kind: 'integer' | 'number' = 'integer') {
  let current = kind;
  const clean = (value: string): string => (current === 'integer' ? wholeNumberOnly(value, true) : decimalOnly(value, true));
  const onInput = (): void => {
    const cleaned = clean(node.value);
    if (cleaned === node.value) return;
    node.value = cleaned;
    node.dispatchEvent(new Event('input', { bubbles: true }));
  };
  node.addEventListener('input', onInput);
  return {
    update(next: 'integer' | 'number') {
      current = next;
    },
    destroy() {
      node.removeEventListener('input', onInput);
    },
  };
}
