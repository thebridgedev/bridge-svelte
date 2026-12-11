// Test stand-in for SvelteKit's $app/environment. `building` is a live binding: a test sets it with setBuilding().
export let building = false;
export const browser = false;
export const dev = true;
export function setBuilding(value: boolean): void {
	building = value;
}
