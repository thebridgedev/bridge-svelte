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

	it("inside My profile's own card, the settings it places draw no second card (TBP-999's card look off with data-bridge-plain)", () => {
		const section = source("./SecuritySettings.svelte");
		expect(section).toMatch(/<div class="bridge-profile-setting" data-bridge-profile-two-step data-bridge-plain>/);
		expect(section).toMatch(/<div class="bridge-profile-setting" data-bridge-passkeys-setting data-bridge-plain>\s*<PasskeyManager/);
	});

	it("My profile's selects look like its fields", () => {
		const profile = source("./MyProfile.svelte");
		expect(profile).toMatch(/<select\s+\{id\}\s+class="bridge-input"/);
		expect(profile).toMatch(/<select id="bridge-profile-language" class="bridge-input"/);
	});
});
