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
		expect(section).toMatch(/<TwoStepAndPassword[^>]*showPassword=\{methods\.includes\(\x27password\x27\)\}/);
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
});
