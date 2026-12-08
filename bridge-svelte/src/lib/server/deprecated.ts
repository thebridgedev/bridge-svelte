const said = new Set<string>();

/** Says once per process that an old name still works, goes in the next major, and which name replaces it (the naming table). */
export function deprecated(old: string, now: string): void {
	if (said.has(old)) return;
	said.add(old);
	console.warn(`[bridge] ${old} is deprecated and goes in the next major version: use ${now}. It still works the same.`);
}

/** For tests: forget what was said. */
export function forgetDeprecations(): void {
	said.clear();
}
