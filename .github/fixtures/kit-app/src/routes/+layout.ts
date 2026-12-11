import { bridgeBootstrap } from '@nebulr-group/bridge-svelte';
import { ISSUER } from '../lib/issuer';

export const ssr = false;
export const load = bridgeBootstrap({ issuer: ISSUER, rules: [{ match: '/', public: true }] });
