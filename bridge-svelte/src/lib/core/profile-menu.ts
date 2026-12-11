/**
 * What `<ProfileMenu>` shows and how its keys move (TBP-1242), apart from the component so both can be tested in Node.
 */

/** A row's address: a string, `undefined` for the package's own page, `null` or `false` to leave the row out. */
export type MenuHref = string | null | false | undefined;

export type MenuRowKey = 'profile' | 'security' | 'team' | 'subscription';

export interface MenuRow {
	readonly key: MenuRowKey;
	readonly href: string;
}

export interface MenuRowsInput {
	readonly authBase: string;
	readonly billingBase: string;
	readonly profileHref?: MenuHref;
	readonly securityHref?: MenuHref;
	readonly teamHref?: MenuHref;
	readonly subscriptionHref?: MenuHref;
	/** Whether the person may manage the team (the team flag is on). */
	readonly mayManageTeam: boolean;
	/** Whether the person may manage billing (the subscription flag is on). */
	readonly mayManageBilling: boolean;
}

function resolve(href: MenuHref, fallback: string): string | null {
	if (href === null || href === false) return null;
	return href ?? fallback;
}

/** The built-in rows, in the owner's order: Profile, Security, Team, Subscription. */
export function menuRows(input: MenuRowsInput): readonly MenuRow[] {
	const rows: MenuRow[] = [];
	const add = (key: MenuRowKey, href: string | null, shown = true) => {
		if (href !== null && shown) rows.push({ key, href });
	};
	add('profile', resolve(input.profileHref, `${input.authBase}/profile`));
	add('security', resolve(input.securityHref, `${input.authBase}/security`));
	add('team', resolve(input.teamHref, `${input.authBase}/team`), input.mayManageTeam);
	add('subscription', resolve(input.subscriptionHref, input.billingBase), input.mayManageBilling);
	return rows;
}

/** The signed-out links: Sign in and Sign up, each left out with `null` or `false`. */
export function signedOutLinks(authBase: string, signInHref: MenuHref, signUpHref: MenuHref): { signIn: string | null; signUp: string | null } {
	return { signIn: resolve(signInHref, `${authBase}/sign-in`), signUp: resolve(signUpHref, `${authBase}/sign-up`) };
}

export interface Person {
	readonly firstName?: string | null;
	readonly lastName?: string | null;
	readonly email?: string | null;
}

/** The name the menu shows: first and last name, or the email while there is none (as `<ProfileName>`). */
export function displayName(person: Person | null | undefined): string {
	const full = [person?.firstName, person?.lastName].filter((part) => part && part.trim() !== '').join(' ');
	return full !== '' ? full : (person?.email ?? '');
}

/** The avatar's letters: the first letters of the first and last name, else of the one name, else of the email. */
export function initials(person: Person | null | undefined): string {
	const first = person?.firstName?.trim() ?? '';
	const last = person?.lastName?.trim() ?? '';
	const letters = first !== '' || last !== '' ? `${first.charAt(0)}${last.charAt(0)}` : (person?.email?.trim().charAt(0) ?? '');
	return letters.toUpperCase() || '?';
}

/**
 * Where focus goes for a key in the open menu (WAI-ARIA menu button): arrows wrap, Home and End jump. Null for a key
 * the menu does not move on.
 */
export function moveFocus(key: string, current: number, count: number): number | null {
	if (count === 0) return null;
	switch (key) {
		case 'ArrowDown':
			return current < 0 ? 0 : (current + 1) % count;
		case 'ArrowUp':
			return current < 0 ? count - 1 : (current - 1 + count) % count;
		case 'Home':
			return 0;
		case 'End':
			return count - 1;
		default:
			return null;
	}
}

/** Which item a key on the closed trigger opens the menu on: the first, the last, or none (the key does not open it). */
export function openingFocus(key: string): 'first' | 'last' | null {
	if (key === 'ArrowDown' || key === 'Enter' || key === ' ') return 'first';
	if (key === 'ArrowUp') return 'last';
	return null;
}
