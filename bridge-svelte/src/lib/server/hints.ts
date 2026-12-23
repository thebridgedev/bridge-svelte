import type { Hint } from '@nebulr-group/bridge-auth-core/server';

/** How long a server hints function may take before the request is decided without the app's hints. */
export const HINTS_TIMEOUT_MS = 2_000;

/**
 * Calls the app's server hints function, waiting at most `timeoutMs`. Fails closed: a function that throws, answers
 * later or answers something that is not an object gives no hints, so a flag whose rule needs one stays off and the
 * route is refused, with a `[bridge]` warning once per process. Keys starting with `bridge:` are left out by auth-core.
 */
/** A failing hints function is said once per process: it fails the same way on every request. */
let told = false;
function warnOnce(message: string): void {
	if (told) return;
	told = true;
	console.warn(message);
}

/** For tests: say it again. */
export function resetHintsWarning(): void {
	told = false;
}

export async function serverHints<A extends unknown[]>(
	hints: (...args: A) => unknown,
	args: A,
	timeoutMs: number,
	warn: (message: string) => void = warnOnce,
): Promise<Readonly<Record<string, Hint>>> {
	let timer: ReturnType<typeof setTimeout> | undefined;
	const late = Symbol('late');
	const asked = Promise.resolve().then(() => hints(...args));
	// An answer after the timeout is ignored, a late failure too.
	asked.catch(() => undefined);
	try {
		const answer = await Promise.race([asked, new Promise<typeof late>((resolve) => (timer = setTimeout(() => resolve(late), timeoutMs)))]);
		if (answer === late) {
			warn(`[bridge] The hints function gave no answer within ${String(timeoutMs)} ms: this request's flags are read without the app's hints, so a flag whose rule needs one stays off.`);
			return {};
		}
		if (typeof answer !== 'object' || answer === null || Array.isArray(answer)) return {};
		return answer as Readonly<Record<string, Hint>>;
	} catch (failure) {
		warn(`[bridge] The hints function failed (${failure instanceof Error ? failure.message : String(failure)}): this request's flags are read without the app's hints, so a flag whose rule needs one stays off.`);
		return {};
	} finally {
		if (timer !== undefined) clearTimeout(timer);
	}
}
