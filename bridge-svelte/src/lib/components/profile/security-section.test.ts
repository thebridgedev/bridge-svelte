/**
 * My profile's Security settings (TBP-835): the ready-made two-step and password component (TBP-848/869) is placed in it,
 * not copied, beside passkeys and the emailed link for someone who does not know their current password.
 */
import { readFileSync } from "node:fs";
import { describe, expect, it } from "vitest";

const source = (path: string) => readFileSync(new URL(path, import.meta.url), "utf8");

describe("My profile's Security settings", () => {
	it("renders the ready-made <SecuritySettings> (two-step and change password), passkeys and the password link", () => {
		const section = source("./SecuritySettings.svelte");
		expect(section).toContain("import TwoStepAndPassword from \x27../auth/SecuritySettings.svelte\x27");
		// The password is its own section (TBP-1141): the two-step component shows none of it.
		expect(section).toMatch(/<TwoStepAndPassword[^>]*showPassword=\{false\}/);
		expect(section).toContain("<PasskeyManager");
		expect(section).toContain("profile.password.forgot");
		// One implementation: no second copy of the two-step screens in the profile folder.
		expect(section).not.toContain("security.totp");
	});

	it("My profile'shows it unless showSecurity is false", () => {
		expect(source("./MyProfile.svelte")).toMatch(/\{#if showSecurity\}\s*<SecuritySettings /);
	});

	it("inside My profile's own card, the settings it places keep their look but draw no second card (TBP-999 x TBP-835)", () => {
		const css = source("../../styles.css");
		const rule = /\.bridge-profile-section :where\(\.bridge-security, \.bridge-change-password, \.bridge-passkeys[^)]*\) \{([^}]*)\}/.exec(css)?.[1] ?? "";
		for (const each of ["border: 0", "box-shadow: none", "padding: 0", "background: transparent"]) expect(rule).toContain(each);
		// Later in the sheet than the card rule, so it wins at the same weight.
		expect(css.indexOf(".bridge-profile-section :where(")).toBeGreaterThan(css.indexOf(":where(.bridge-security, .bridge-change-password"));
		expect(source("./SecuritySettings.svelte")).not.toContain("data-bridge-plain");
	});

	it("My profile's selects look like its fields", () => {
		const profile = source("./MyProfile.svelte");
		expect(profile).toMatch(/<select\s+\{id\}\s+class="bridge-input"/);
		expect(profile).toMatch(/<select id="bridge-profile-language" class="bridge-input"/);
	});

	it("someone with no password is offered \"Set a password\" by an emailed link, never Change password with a Current password field (TBP-1075)", () => {
		const section = source("./SecuritySettings.svelte");
		expect(section).toContain("passkeys.passwordState()");
		expect(section).toMatch(/\{#if methods\.includes\(\x27password\x27\) && passwordSet === false\}[\s\S]*profile\.password\.noneText[\s\S]*data-bridge-profile-password-set[\s\S]*profile\.password\.set\x27\)/);
	});

	it("one Password section (TBP-1141): Set a password with none; with one, Change password, the emailed link and Remove where allowed; passkeys show no second one", () => {
		const section = source("./SecuritySettings.svelte");
		// Two blocks, either-or, each headed Password; nothing else in the section is headed Password.
		expect(section.match(/password\.rowHeading/g)).toHaveLength(2);
		expect(section).toMatch(/\{#if methods\.includes\(\x27password\x27\) && passwordSet === false\}[\s\S]*\{:else if methods\.includes\(\x27password\x27\)\}[\s\S]*<ChangePassword heading=\{null\}[\s\S]*profile\.password\.forgot[\s\S]*<PasswordRemoval[^>]*brief/);
		expect(section).toMatch(/\{#if passwordState\?\.set\}\s*<PasswordRemoval/);
		expect(section).toMatch(/<PasskeyManager showPassword=\{false\}/);
		// Passkeys alone still show the password row, through the same removal.
		const manager = source("../auth/PasskeyManager.svelte");
		expect(manager).toMatch(/\{#if showPassword && password !== null\}[\s\S]*<PasswordRemoval \{password\}/);
		expect(manager).toContain("showPassword = true");
	});

	it("adding a passkey: the name field is labelled, a device that has one already is told to add one on another device, next to the button (TBP-1075)", () => {
		const manager = source("../auth/PasskeyManager.svelte");
		expect(manager).toMatch(/<label for="bridge-passkey-name">\{t\(\x27passkey\.nameLabel\x27\)\}<\/label>\s*<input id="bridge-passkey-name"/);
		expect(manager).toMatch(/error\.code === \x27passkey_exists\x27\) \{\s*deviceHasOne = true;\s*addFailure = t\(\x27passkey\.addAnotherHint\x27\)/);
		expect(manager).toContain("deviceHasOne ? t(\x27passkey.addAnother\x27) : t(\x27passkey.add\x27)");
		// The error sits in the add form, under the button.
		const form = /class="bridge-passkey-add" data-bridge-passkey-add-form>[\s\S]*?<\/form>/.exec(manager)?.[0] ?? "";
		expect(form).toContain("data-bridge-passkey-add-error");
	});
});
