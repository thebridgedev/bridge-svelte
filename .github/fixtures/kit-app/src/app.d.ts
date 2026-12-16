// As the README says: the starter's app.d.ts, with locals.bridge typed for the server sign-in session (TBP-1318).
import type { BridgeLocals } from '@nebulr-group/bridge-svelte/server';

declare global {
	namespace App {
		// interface Error {}
		interface Locals {
			bridge: BridgeLocals;
		}
		// interface PageData {}
		// interface PageState {}
		// interface Platform {}
	}
}

export {};
