/**
 * The audit log in plain words (TBP-73): who did something and what, for Bridge's own event types. Any other type (an
 * app's own `app.*` events) reads as its name. The same wording is in Bridge's dashboard (Events) and in bridge-svelte's
 * team panel (Activity); keep the two copies the same. Here the words come from the plugin's catalogue
 * (`team.words.*`), in the screen's language; the English there is the dashboard's wording.
 */
import { translator, type BridgeMessageKey, type BridgeTranslator } from '../../core/i18n.js';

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
	if (given === null) return translator()('team.words.aRole');
	const named = lookup.role?.(given);
	if (named) return named;
	const words = given.replace(/[_-]+/g, ' ').toLowerCase();
	return words.charAt(0).toUpperCase() + words.slice(1);
}

/** A person by name: the page's lookup, else the name or address the event kept for them, else "a former member". */
export function personWord(userId: unknown, data: Readonly<Record<string, unknown>> = {}, lookup: WordsLookup = {}): string {
	return personIn(translator(), userId, data, lookup);
}

function personIn(t: BridgeTranslator, userId: unknown, data: Readonly<Record<string, unknown>>, lookup: WordsLookup): string {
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
	return t('team.words.formerMember');
}

/** A person as the subject of a sentence: "A former member" starts with a capital. */
function subjectIn(t: BridgeTranslator, userId: unknown, data: Readonly<Record<string, unknown>>, lookup: WordsLookup): string {
	const who = personIn(t, userId, data, lookup);
	return who === t('team.words.formerMember') ? capital(who) : who;
}

const capital = (sentence: string): string => sentence.charAt(0).toUpperCase() + sentence.slice(1);

/** Who did it: the person, "Key '<name>'" for a key, "Bridge" for Bridge's own work. */
export function whoOf(event: WordsEvent, lookup: WordsLookup = {}): string {
	const t = translator();
	const actor = event.actor;
	if (actor === null || actor.kind === 'service' || actor.kind === 'job') return 'Bridge';
	if (actor.kind === 'person') return subjectIn(t, actor.id, event.data ?? {}, lookup);
	if (actor.kind === 'app_key' || actor.kind === 'personal_key' || actor.kind === 'service_account_key') {
		const name = actor.id === null ? null : lookup.key?.(actor.id);
		return name ? t('team.words.key', { name }) : t('team.words.aKey');
	}
	return 'Bridge';
}

/** How a session was used, after "Signed in": " with the CLI". */
const SESSION: Readonly<Record<string, BridgeMessageKey>> = { cli: 'team.words.withCli', assistant: 'team.words.withAssistant' };

const SIGN_IN_FAILED: Readonly<Record<string, BridgeMessageKey>> = {
	wrong_credentials: 'team.words.wrongPassword',
	wrong_code: 'team.words.wrongCode',
	wrong_backup_code: 'team.words.wrongBackupCode',
};

const SECOND_STEP: Readonly<Record<string, BridgeMessageKey>> = {
	totp: 'team.words.method.totp',
	sms: 'team.words.method.sms',
	email: 'team.words.method.email',
};

/** The workspace's fields by name; any other field reads as its own name. */
const FIELDS: Readonly<Record<string, BridgeMessageKey>> = {
	name: 'team.words.field.name',
	logo: 'team.words.field.logo',
	companyLogin: 'team.words.field.companyLogin',
	mfa: 'team.words.field.mfa',
	assistants: 'team.words.field.assistants',
};

/** A workspace's changed fields, in words: "name and logo". */
function fields(t: BridgeTranslator, changed: string[]): string {
	const words = changed.map((each) => (FIELDS[each] === undefined ? each : t(FIELDS[each] as BridgeMessageKey)));
	if (words.length <= 1) return words[0] ?? t('team.words.field.settings');
	return t('team.words.list', { list: words.slice(0, -1).join(', '), last: words.at(-1) as string });
}

/**
 * Sentences whose subject is the person the event is about (`data.user`): "Joined as Admin". When Bridge or a key did it for them
 * (a first company-login sign-in, directory sync), Who is not that person, so What names them (TBP-1184): "Anna Admin joined as Admin".
 * Every language writes these verb first, so the name goes in front of the sentence with its first letter made small.
 */
const OWN_ACT: ReadonlySet<BridgeMessageKey> = new Set<BridgeMessageKey>([
	'team.words.joinedAs',
	'team.words.joinedOwner',
	'team.words.ownerAccepted',
	'team.words.left',
	'team.words.signedIn',
	'team.words.signedOut',
	'team.words.ownProfileChanged',
	'team.words.passwordRemoved',
	'team.words.ownAccountDeleted',
	'team.words.accountCreated',
	'team.words.passkeyAdded',
	'team.words.passkeyRemoved',
]);

/** What happened, in plain words. */
export function whatOf(event: WordsEvent, lookup: WordsLookup = {}): string {
	const t = translator();
	const said = sentenceOf(t, event, lookup);
	const sentence = said.text;
	const d = event.data ?? {};
	const forSomeone = event.actor === null || event.actor.kind !== 'person';
	if (!forSomeone || text(d['user']) === null || said.key === null || !OWN_ACT.has(said.key)) return sentence;
	return `${subjectIn(t, d['user'], d, lookup)} ${sentence.charAt(0).toLowerCase()}${sentence.slice(1)}`;
}

/** What happened, in plain words, with the one who did it as its subject; and the catalogue's key for it (null for an app's own event). */
function sentenceOf(t: BridgeTranslator, event: WordsEvent, lookup: WordsLookup): { readonly key: BridgeMessageKey | null; readonly text: string } {
	const d = event.data ?? {};
	const someone = () => personIn(t, d['user'], d, lookup);
	const self = event.actor?.kind === 'person' && text(d['user']) !== null && event.actor.id === text(d['user']);
	const say = (key: BridgeMessageKey, vars?: Record<string, string>) => ({ key, text: t(key, vars) });
	// A sentence whose last value may be missing: no space is left where it would go.
	const sayTrimmed = (key: BridgeMessageKey, vars: Record<string, string>) => ({ key, text: t(key, vars).replace(/\s+/g, ' ').trim() });
	const session = () => (SESSION[String(d['kind'])] === undefined ? '' : t(SESSION[String(d['kind'])] as BridgeMessageKey));
	switch (event.type) {
		case 'identity.signed_in':
		case 'identity.passkey_signed_in':
			return say('team.words.signedIn', { how: session() });
		case 'identity.signed_out': {
			const how = session();
			if (d['reason'] === 'signed_out' || d['reason'] === 'ended_by_person') return say('team.words.signedOut', { how });
			if (d['reason'] === 'expired') return say('team.words.sessionExpired', { how });
			if (d['reason'] === 'connection_ended') return self ? say('team.words.endedOwnSession', { how }) : say('team.words.endedSession', { person: someone(), how });
			return say('team.words.sessionEnded', { how });
		}
		case 'identity.sign_in_failed': {
			const reason = SIGN_IN_FAILED[String(d['reason'])];
			return reason === undefined ? say('team.words.signInFailed') : say('team.words.signInFailedBecause', { reason: t(reason) });
		}
		case 'identity.passkey_sign_in_failed':
			return say('team.words.passkeySignInFailed');
		case 'identity.account_created':
			return say('team.words.accountCreated');
		case 'identity.passkey_added':
			return say('team.words.passkeyAdded');
		case 'identity.passkey_removed':
			return d['by'] === 'admin' ? say('team.words.passkeyRemovedFor', { person: someone() }) : say('team.words.passkeyRemoved');
		case 'identity.password_removed':
			return say('team.words.passwordRemoved');
		case 'identity.second_step_changed': {
			const method = t(SECOND_STEP[String(d['method'])] ?? 'team.words.method.other');
			const whose = d['by'] === 'person' ? '' : t('team.words.forPerson', { person: someone() });
			switch (d['change']) {
				case 'added': return say('team.words.secondStepAdded', { method, whose });
				case 'removed': return say('team.words.secondStepRemoved', { method, whose });
				case 'turned_on': return say('team.words.twoStepOn', { whose });
				case 'turned_off': return say('team.words.twoStepOff', { whose });
				case 'reset': return say('team.words.twoStepReset', { whose });
				default: return say('team.words.recoveryCodes', { whose });
			}
		}
		case 'identity.password_link_made':
			return say('team.words.passwordLink', { person: someone() });
		case 'identity.sign_in_settings_changed':
			return say('team.words.signInSettings');
		case 'identity.key_expiring':
			return say('team.words.keyExpiring', { name: text(d['name']) ?? t('team.words.unnamed') });
		case 'identity.tool_connected':
			return say('team.words.toolConnected');
		case 'accounts.user_created':
			return say('team.words.userCreated');
		case 'accounts.user_updated':
			return self ? say('team.words.ownProfileChanged') : say('team.words.profileChanged', { person: someone() });
		case 'accounts.user_suspended':
			return say('team.words.suspended', { person: someone() });
		case 'accounts.user_resumed':
			return say('team.words.userResumed', { person: someone() });
		case 'accounts.user_deleted':
			return d['by'] === 'self' ? say('team.words.ownAccountDeleted') : say('team.words.userDeleted', { person: someone() });
		case 'accounts.workspace_created': {
			const name = text(d['name']);
			return name ? say('team.words.workspaceCreatedNamed', { name }) : say('team.words.workspaceCreated');
		}
		case 'accounts.workspace_updated':
			return say('team.words.workspaceUpdated', { fields: fields(t, list(d['changed'])) });
		case 'accounts.workspace_suspended':
			return say('team.words.workspaceSuspended');
		case 'accounts.workspace_resumed':
			return say('team.words.workspaceResumed');
		case 'accounts.workspace_deletion_scheduled':
			return say('team.words.workspaceDeletionScheduled');
		case 'accounts.workspace_restored':
			return say('team.words.workspaceRestored');
		case 'accounts.workspace_deleted':
			return say('team.words.workspaceDeleted');
		case 'accounts.member_joined':
			if (d['via'] === 'created') return say('team.words.joinedOwner');
			if (self || d['via'] === 'invite' || d['via'] === 'company_login') return say('team.words.joinedAs', { role: roleWord(d['role'], lookup) });
			return say('team.words.addedAs', { person: someone(), role: roleWord(d['role'], lookup) });
		case 'accounts.member_updated':
			return list(d['changed']).includes('role')
				? say('team.words.roleChangedTo', { person: someone(), role: roleWord(d['role'], lookup) })
				: say('team.words.detailsChanged', { person: someone() });
		case 'accounts.member_removed':
			return self ? say('team.words.left') : say('team.words.memberRemoved', { person: someone() });
		case 'accounts.member_suspended':
			return say('team.words.suspended', { person: someone() });
		case 'accounts.member_resumed':
			return say('team.words.memberResumed', { person: someone() });
		case 'accounts.owner_offered':
			return say('team.words.ownerOffered', { person: someone() });
		case 'accounts.owner_accepted':
			return say('team.words.ownerAccepted');
		case 'accounts.invite_created':
			return say('team.words.invited', { role: roleWord(d['role'], lookup) });
		case 'accounts.invite_revoked':
			return say('team.words.inviteRevoked');
		case 'accounts.role_changed': {
			const key = d['change'] === 'created' ? 'team.words.roleCreated' : d['change'] === 'deleted' ? 'team.words.roleDeleted' : 'team.words.roleChanged';
			return say(key, { role: roleWord(d['role'], lookup) });
		}
		case 'accounts.privilege_changed': {
			const key = d['change'] === 'created' ? 'team.words.privilegeCreated' : d['change'] === 'deleted' ? 'team.words.privilegeDeleted' : 'team.words.privilegeChanged';
			return sayTrimmed(key, { privilege: text(d['privilege']) ?? '' });
		}
		case 'accounts.settings_changed':
			return say('team.words.accountSettings');
		case 'billing.subscription_started':
			return sayTrimmed('team.words.planStarted', { plan: text(d['planName']) ?? text(d['plan']) ?? '' });
		case 'billing.subscription_changed':
			return say('team.words.planChanged', { plan: text(d['planName']) ?? text(d['plan']) ?? t('team.words.anotherPlan') });
		case 'billing.subscription_canceled':
			return say('team.words.planCanceled');
		case 'billing.subscription_reactivated':
			return say('team.words.planKept');
		case 'billing.subscription_ended':
			return say('team.words.planEnded');
		case 'billing.trial_started':
			return say('team.words.trialStarted');
		case 'billing.payment_succeeded':
			return say('team.words.paymentSucceeded');
		case 'billing.payment_failed':
			return say('team.words.paymentFailed');
		case 'flags.flag_changed': {
			const flag = d['flag'] !== null && typeof d['flag'] === 'object' ? text((d['flag'] as Record<string, unknown>)['key']) : text(d['flag']);
			const verbs: Record<string, BridgeMessageKey> = { created: 'team.words.flagCreated', killed: 'team.words.flagKilled', restored: 'team.words.flagRestored', deleted: 'team.words.flagDeleted' };
			return sayTrimmed(verbs[String(d['change'])] ?? 'team.words.flagChanged', { flag: flag ?? '' });
		}
		case 'flags.segment_changed':
			return say('team.words.segmentChanged');
		case 'flags.schedule_changed':
			return say('team.words.scheduleChanged');
		default:
			return { key: null, text: event.type };
	}
}
