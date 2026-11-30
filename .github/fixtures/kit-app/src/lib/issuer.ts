// The fake Bridge the smoke test starts (fake-bridge.mjs). A real app reads PUBLIC_BRIDGE_ISSUER instead.
export const ISSUER = `http://localhost:${import.meta.env.VITE_FAKE_BRIDGE_PORT ?? '4799'}/identity-access/apps/app-test`;
