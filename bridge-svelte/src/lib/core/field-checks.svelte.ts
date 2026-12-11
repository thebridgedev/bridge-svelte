import { focusFirstProblem, showPressed, type FieldProblems } from './form-check.js';

/**
 * A form's own checks, as state (TBP-1085, TBP-1103): the message under each field that blocks the form, shown while the
 * field still holds what was checked (typing in it clears its message), and the cursor on the first one to fix.
 *
 *   const checks = new FieldChecks();
 *   if (!checks.check(form, { email: email.trim() ? undefined : t('form.emailMissing') }, { email })) return;
 *   <FieldError id="x-problem" field="email" message={checks.of('email', email)} />
 */
export class FieldChecks {
  #problems = $state<FieldProblems>({});
  #checked = $state<Record<string, string>>({});

  /** The message for a field, while it still holds the value it was checked with. */
  of(name: string, value: string): string | null {
    const problem = this.#problems[name];
    return problem !== undefined && this.#checked[name] === value ? problem : null;
  }

  /**
   * Shows the problems found (a field with an undefined message has none), with the values they were found in, moves the
   * cursor to the first one, and answers whether the form may be sent. The submit button looks pressed for a moment either way.
   */
  check(form: HTMLFormElement | null | undefined, found: Record<string, string | undefined>, values: Record<string, string>): boolean {
    showPressed(form);
    const problems: FieldProblems = {};
    for (const [name, message] of Object.entries(found)) if (message !== undefined) problems[name] = message;
    this.#problems = problems;
    this.#checked = { ...values };
    return !focusFirstProblem(form, problems);
  }

  /** Adds one problem after the form was sent (Bridge's own answer about a field), shown until the field changes. */
  add(name: string, message: string, value: string): void {
    this.#problems = { ...this.#problems, [name]: message };
    this.#checked = { ...this.#checked, [name]: value };
  }

  clear(): void {
    this.#problems = {};
    this.#checked = {};
  }
}
