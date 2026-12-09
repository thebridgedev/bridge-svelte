/**
 * A translated sentence with values a component shows in markup (in bold, say): "Switch from {current} to {plan}". The
 * sentence comes from the language's catalogue with the named placeholders kept, so each language puts the values where
 * its grammar wants them; the component renders the text pieces as text and each named piece as it likes.
 */
export type TextPart = { readonly text: string } | { readonly value: string };

/** Splits the sentence into text and the named placeholders (`{plan}`), in the order the language writes them. */
export function textParts(sentence: string, names: readonly string[]): TextPart[] {
	if (names.length === 0) return sentence === '' ? [] : [{ text: sentence }];
	const pattern = new RegExp(`(${names.map((name) => `\\{${name}\\}`).join('|')})`);
	return sentence
		.split(pattern)
		.filter((piece) => piece !== '')
		.map((piece): TextPart => {
			const named = /^\{(\w+)\}$/.exec(piece)?.[1];
			return named !== undefined && names.includes(named) ? { value: named } : { text: piece };
		});
}

/** The placeholders kept as they are, to pass to the translator: `{ plan: '{plan}' }`. */
export function keep(names: readonly string[]): Record<string, string> {
	return Object.fromEntries(names.map((name) => [name, `{${name}}`]));
}
