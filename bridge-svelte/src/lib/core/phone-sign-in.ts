/**
 * "Sign in with your phone" (TBP-1216): the short-code sign-in (auth-core's `deviceSignIn`) as a sign-in method of the
 * ready-made sign-in page. The app chooses how the page shows it (Bridge's sign-in settings, `tools.phoneSignIn`, said by
 * the sign-in options as `phoneSignIn` while it is on): `option`, a button under the form, and a TV-like screen opens on
 * the code; `only`, the code with no form; `link`, not shown, reached at `/auth/phone` only. The decisions live here, so
 * `<SignInForm>`, `<BridgeAuthRoutes>` and `<DeviceSignIn>` decide the same way.
 */
import type { SignInOptions } from '@nebulr-group/bridge-auth-core';

export type PhoneSignIn = 'option' | 'only' | 'link';

/** How the app's sign-in page shows phone sign-in, or null when the app has it off (or Bridge is older). */
export function phoneSignInOf(options: SignInOptions | null | undefined): PhoneSignIn | null {
	const said = (options as { readonly phoneSignIn?: unknown } | null | undefined)?.phoneSignIn;
	return said === 'option' || said === 'only' || said === 'link' ? said : null;
}

/** What the screen answers about itself: `matchMedia` and the viewport's width in CSS pixels. */
export interface ScreenFacts {
	readonly matches: (query: string) => boolean;
	readonly width: number;
}

/** The browser's own facts, or null outside one. */
export function screenFacts(): ScreenFacts | null {
	if (typeof window === 'undefined' || typeof window.matchMedia !== 'function') return null;
	return { matches: (query) => window.matchMedia(query).matches, width: window.innerWidth };
}

/**
 * Whether this is a TV-like screen: no mouse and no touch screen to tap a form with, and a large screen. A TV's browser
 * says it has no hover and no pointer, or only a coarse one (a remote); many draw at 960 CSS pixels wide on a 1080p
 * panel. A tablet also says coarse, so coarse counts only from 1600 pixels, wider than any tablet; a screen with any fine
 * pointer (a mouse, a trackpad) is never TV-like.
 */
export function isTvLike(screen: ScreenFacts | null = screenFacts()): boolean {
	if (screen === null) return false;
	if (!screen.matches('(hover: none)') || screen.matches('(any-pointer: fine)')) return false;
	if (screen.matches('(pointer: none)')) return screen.width >= 960;
	if (screen.matches('(pointer: coarse)')) return screen.width >= 1600;
	return false;
}

/** What the sign-in page opens on: the code view, the form with the button under it, or the form alone. */
export type FirstView = 'code' | 'form-with-button' | 'form';

/**
 * What the sign-in page shows first. A sign-in on the way to the code page (`/auth/device`, where a signed-in person
 * approves another screen's code) always gets the form: the phone that approves signs in the usual way. A page that signs
 * in for another app's request (Bridge's hosted page) cannot hand a phone sign-in on to the app, so it shows the form too.
 */
export function firstView(mode: PhoneSignIn | null, facts: { readonly tvLike: boolean; readonly toCodePage?: boolean; readonly forRequest?: boolean }): FirstView {
	if (mode === null || mode === 'link' || facts.toCodePage === true || facts.forRequest === true) return 'form';
	if (mode === 'only') return 'code';
	return facts.tvLike ? 'code' : 'form-with-button';
}

/** "Use email instead" was pressed in this page load: the sign-in page then opens on the form, not the code again. */
let usesEmail = false;
export function chooseEmail(): void {
	usesEmail = true;
}
export function emailChosen(): boolean {
	return usesEmail;
}
/** For tests. */
export function resetPhoneChoice(): void {
	usesEmail = false;
}

/** Whether a return-to address is the app's code page (`<authBase>/device`). */
export function isCodePage(returnTo: string | null | undefined, authBase: string): boolean {
	if (typeof returnTo !== 'string' || returnTo === '') return false;
	try {
		const path = new URL(returnTo, 'http://x').pathname.replace(/\/+$/, '');
		return path === `${authBase.replace(/\/+$/, '')}/device`;
	} catch {
		return false;
	}
}

/** The browser and the system a user agent names, each null when it names none known. */
export function browserAndSystem(userAgent: string): { readonly browser: string | null; readonly system: string | null; readonly tv: boolean } {
	const ua = userAgent;
	const tvs: readonly [RegExp, string][] = [
		[/SMART-TV|Tizen/i, 'Samsung TV'],
		[/Web0S|webOS|NetCast/i, 'LG TV'],
		[/CrKey/, 'Chromecast'],
		[/AFT[A-Z]/, 'Fire TV'],
		[/Android TV|GoogleTV|BRAVIA/i, 'Android TV'],
		[/AppleTV|tvOS/i, 'Apple TV'],
		[/PlayStation/i, 'PlayStation'],
		[/Xbox/i, 'Xbox'],
	];
	for (const [pattern, name] of tvs) if (pattern.test(ua)) return { browser: null, system: name, tv: true };
	const systems: readonly [RegExp, string][] = [
		[/iPhone/, 'iPhone'],
		[/iPad/, 'iPad'],
		[/Android/, 'Android'],
		[/CrOS/, 'ChromeOS'],
		[/Windows/, 'Windows'],
		[/Macintosh|Mac OS X/, 'Mac'],
		[/Linux/, 'Linux'],
	];
	const browsers: readonly [RegExp, string][] = [
		[/Edg(e|A|iOS)?\//, 'Edge'],
		[/OPR\/|Opera/, 'Opera'],
		[/SamsungBrowser\//, 'Samsung Internet'],
		[/Firefox\/|FxiOS\//, 'Firefox'],
		[/Chrome\/|CriOS\//, 'Chrome'],
		[/Version\/[\d.]+.*Safari\//, 'Safari'],
	];
	const system = systems.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
	const browser = browsers.find(([pattern]) => pattern.test(ua))?.[1] ?? null;
	return { browser, system, tv: false };
}

/**
 * The name a screen gives itself when the app gives none: the browser and the computer, "Chrome on Mac", from
 * `combine` (the screen's language: "{browser} on {system}"); a TV by its kind, "Samsung TV". At most 60 characters,
 * as Bridge takes; "Browser" when the user agent says nothing known.
 */
export function defaultDeviceName(userAgent: string, combine: (browser: string, system: string) => string = (b, s) => `${b} on ${s}`): string {
	const { browser, system, tv } = browserAndSystem(userAgent);
	const name = tv || browser === null ? (system ?? browser ?? 'Browser') : system === null ? browser : combine(browser, system);
	return [...name].slice(0, 60).join('').trim() || 'Browser';
}
