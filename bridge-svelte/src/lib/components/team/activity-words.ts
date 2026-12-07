/**
 * The audit log in plain words (TBP-73): who did something and what, for Bridge's own event types. Any other type (an
 * app's own `app.*` events) reads as its name. The same wording is in Bridge's dashboard (Events) and in bridge-svelte's
 * team panel (Activity); keep the two copies the same.
 */

/** An event as Bridge's audit log gives it out. */
export interface WordsEvent {
	readonly type: string;
	readonly actor: { readonly kind: string; readonly id: string | null } | null;
	readonly userId?: string | null;
	readonly data?: Readonly<Record<string, unknown>> | null;
}

/** What the page knows to name things: a person by their User id, a role by its key, a key by its id. Null when unknown. */
export interface WordsLookup {
	readonly person?: (userId: string) => string | null;
	readonly role?: (key: string) => string | null;
	readonly key?: (keyId: string) => string | null;
}

const text = (value: unknown): string | null => (typeof value === 'string' && value.trim() !== '' ? value.trim() : null);
const list = (value: unknown): string[] => (Array.isArray(value) ? value.filter((each): each is string => typeof each === 'string') : []);

/** A role by its name, else its key as a word ("ADMIN" reads "Admin"). */
export function roleWord(key: unknown, lookup: WordsLookup = {}): string {
	const given = text(key);
	if (given === null) return 'a role';
	const named = lookup.role?.(given);
	if (named) return named;
	const words = given.replace(/[_-]+/g, ' ').toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A person by name: the page's lookup, else the name or address the event kept for them, else "a former member". */
export function personWord(userId: unknown, data: Readonly<Record<string, unknown>> = {}, lookup: WordsLookup = {}): string {
	const id = text(userId);
	const named = id === null ? null : lookup.person?.(id);
	if (named) return named;
	// The event's own fields are about this person only when it names them (`user`).
	if (id !== null && text(data['user']) === id) {
		const name = [text(data['firstName']), text(data['lastName'])].filter(Boolean).join(' ');
		if (name !== '') return name;
		const email = text(data['email']);
		if (email !== null) return email;
	}
	return 'a former member';
}

const capital = (sentence: string): string => sentence.charAt(0).toUpperCase() + sentence.slice(1);

/** Who did it: the person, "Key '<name>'" for a key, "Bridge" for Bridge's own work. */
export function whoOf(event: WordsEvent, lookup: WordsLookup = {}): string {
	const actor = event.actor;
	if (actor === null || actor.kind === 'service' || actor.kind === 'job') return 'Bridge';
	if (actor.kind === 'person') {
		const who = personWord(actor.id, event.data ?? {}, lookup);
		return who === 'a former member' ? capital(who) : who;
	}
	if (actor.kind === 'app_key' || actor.kind === 'personal_key' || actor.kind === 'service_account_key') {
		const name = actor.id === null ? null : lookup.key?.(actor.id);
		return name ? `Key '${name}'` : 'A key';
	}
	return 'Bridge';
}

const SESSION: Readonly<Record<string, string>> = { cli: ' with the CLI', assistant: ' with an AI assistant' };

const SIGN_IN_FAILED: Readonly<Record<string, string>> = {
	wrong_credentials: 'wrong password',
	wrong_code: 'wrong code',
	wrong_backup_code: 'wrong backup code',
};

const SECOND_STEP: Readonly<Record<string, string>> = {
	totp: 'an authenticator app',
	sms: 'text messages',
	email: 'email codes',
};

/** A workspace's changed fields, in words: "name and logo". */
function fields(changed: string[]): string {
	const words = changed.map((each) => (each === 'companyLogin' ? 'company login' : each === 'mfa' ? 'two-step verification' : each === 'assistants' ? 'AI assistants setting' : each));
	if (words.length <= 1) return words[0] ?? 'settings';
	return `${words.slice(0, -1).join(', ')} and ${words.at(-1)}`;
}

/**
 * Sentences whose subject is the person the event is about (`data.user`): "Joined as Admin". When Bridge or a key did it for them
 * (a first company-login sign-in, directory sync), Who is not that person, so What names them (TBP-1184): "Anna Admin joined as Admin".
 */
const OWN_ACT = /^(Joined as |Accepted the Owner role|Left the workspace|Signed in|Signed out|Changed their |Removed their |Deleted their account|Created an account|Added a passkey|Removed a passkey)/;

/** What happened, in plain words. */
export function whatOf(event: WordsEvent, lookup: WordsLookup = {}): string {
	const sentence = sentenceOf(event, lookup);
	const d = event.data ?? {};
	const forSomeone = event.actor === null || event.actor.kind !== 'person';
	if (!forSomeone || text(d['user']) === null || !OWN_ACT.test(sentence)) return sentence;
	const who = personWord(d['user'], d, lookup);
	return `${who === 'a former member' ? capital(who) : who} ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
}

/** What happened, in plain words, with the one who did it as its subject. */
function sentenceOf(event: WordsEvent, lookup: WordsLookup): string {
	const d = event.data ?? {};
	const someone = () => personWord(d['user'], d, lookup);
	const self = event.actor?.kind === 'person' && text(d['user']) !== null && event.actor.id === text(d['user']);
	switch (event.type) {
		case 'identity.signed_in':
		case 'identity.passkey_signed_in':
			return `Signed in${SESSION[String(d['kind'])] ?? ''}`;
		case 'identity.signed_out': {
			const how = SESSION[String(d['kind'])] ?? '';
			if (d['reason'] === 'signed_out' || d['reason'] === 'ended_by_person') return `Signed out${how}`;
			if (d['reason'] === 'expired') return `Session ended${how}: it expired`;
			if (d['reason'] === 'connection_ended') return self ? `Ended a session${how}` : `Ended ${someone()}'s session${how}`;
			return `Session ended${how}`;
		}
		case 'identity.sign_in_failed':
			return `Sign-in failed${SIGN_IN_FAILED[String(d['reason'])] ? `: ${SIGN_IN_FAILED[String(d['reason'])]}` : ''}`;
		case 'identity.passkey_sign_in_failed':
			return 'Sign-in with a passkey failed';
		case 'identity.account_created':
			return 'Created an account';
		case 'identity.passkey_added':
			return 'Added a passkey';
		case 'identity.passkey_removed':
			return d['by'] === 'admin' ? `Removed ${someone()}'s passkey` : 'Removed a passkey';
		case 'identity.password_removed':
			return 'Removed their password';
		case 'identity.second_step_changed': {
			const method = SECOND_STEP[String(d['method'])] ?? 'two-step verification';
			const whose = d['by'] === 'person' ? '' : ` for ${someone()}`;
			switch (d['change']) {
				case 'added': return `Set up ${method}${whose}`;
				case 'removed': return `Removed ${method}${whose}`;
				case 'turned_on': return `Turned two-step verification on${whose}`;
				case 'turned_off': return `Turned two-step verification off${whose}`;
				case 'reset': return `Reset two-step verification${whose}`;
				default: return `Made new recovery codes${whose}`;
			}
		}
		case 'identity.password_link_made':
			return `Made a password reset link for ${someone()}`;
		case 'identity.sign_in_settings_changed':
			return 'Changed the sign-in settings';
		case 'identity.key_expiring':
			return `Key '${text(d['name']) ?? 'unnamed'}' expires soon`;
		case 'identity.tool_connected':
			return 'Connected an AI assistant';
		case 'accounts.user_created':
			return 'Created a user';
		case 'accounts.user_updated':
			return self ? 'Changed their profile' : `Changed ${someone()}'s profile`;
		case 'accounts.user_suspended':
			return `Suspended ${someone()}`;
		case 'accounts.user_resumed':
			return `Let ${someone()} sign in again`;
		case 'accounts.user_deleted':
			return d['by'] === 'self' ? 'Deleted their account' : `Deleted ${someone()}`;
		case 'accounts.workspace_created':
			return text(d['name']) ? `Created the workspace ${text(d['name'])}` : 'Created the workspace';
		case 'accounts.workspace_updated':
			return `Changed the workspace ${fields(list(d['changed']))}`;
		case 'accounts.workspace_suspended':
			return 'Suspended the workspace';
		case 'accounts.workspace_resumed':
			return 'Resumed the workspace';
		case 'accounts.workspace_deletion_scheduled':
			return 'Asked for the workspace to be deleted';
		case 'accounts.workspace_restored':
			return 'Restored the workspace';
		case 'accounts.workspace_deleted':
			return 'Deleted the workspace';
		case 'accounts.member_joined':
			if (d['via'] === 'created') return 'Joined as Owner';
			if (self || d['via'] === 'invite' || d['via'] === 'company_login') return `Joined as ${roleWord(d['role'], lookup)}`;
			return `Added ${someone()} as ${roleWord(d['role'], lookup)}`;
		case 'accounts.member_updated':
			return list(d['changed']).includes('role') ? `Changed ${someone()}'s role to ${roleWord(d['role'], lookup)}` : `Changed ${someone()}'s details`;
		case 'accounts.member_removed':
			return self ? 'Left the workspace' : `Removed ${someone()}`;
		case 'accounts.member_suspended':
			return `Suspended ${someone()}`;
		case 'accounts.member_resumed':
			return `Let ${someone()} back in`;
		case 'accounts.owner_offered':
			return `Offered ${someone()} the Owner role`;
		case 'accounts.owner_accepted':
			return 'Accepted the Owner role';
		case 'accounts.invite_created':
			return `Invited someone as ${roleWord(d['role'], lookup)}`;
		case 'accounts.invite_revoked':
			return 'Revoked an invite';
		case 'accounts.role_changed':
			return `${d['change'] === 'created' ? 'Created' : d['change'] === 'deleted' ? 'Deleted' : 'Changed'} the role ${roleWord(d['role'], lookup)}`;
		case 'accounts.privilege_changed':
			return `${d['change'] === 'created' ? 'Created' : d['change'] === 'deleted' ? 'Deleted' : 'Changed'} the privilege ${text(d['privilege']) ?? ''}`.trim();
		case 'accounts.settings_changed':
			return "Changed the app's account settings";
		case 'billing.subscription_started':
			return `Started the plan ${text(d['planName']) ?? text(d['plan']) ?? ''}`.trim();
		case 'billing.subscription_changed':
			return `Changed the plan to ${text(d['planName']) ?? text(d['plan']) ?? 'another plan'}`;
		case 'billing.subscription_canceled':
			return 'Canceled the plan';
		case 'billing.subscription_reactivated':
			return 'Kept the plan after canceling';
		case 'billing.subscription_ended':
			return 'The plan ended';
		case 'billing.trial_started':
			return 'Started a trial';
		case 'billing.payment_succeeded':
			return 'Payment succeeded';
		case 'billing.payment_failed':
			return 'Payment failed';
		case 'flags.flag_changed': {
			const flag = d['flag'] !== null && typeof d['flag'] === 'object' ? text((d['flag'] as Record<string, unknown>)['key']) : text(d['flag']);
			const verb = { created: 'Created', killed: 'Switched off', restored: 'Switched back on', deleted: 'Deleted' }[String(d['change'])] ?? 'Changed';
			return `${verb} the flag ${flag ?? ''}`.trim();
		}
		case 'flags.segment_changed':
			return 'Changed a segment';
		case 'flags.schedule_changed':
			return "Changed a flag's schedule";
		default:
			return event.type;
	}
}
