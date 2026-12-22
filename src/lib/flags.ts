import { useEffect, useState } from 'react';
import { AppState } from 'react-native';

import { getPostHog } from './analytics';

export type FlagKey = 'bounties' | 'peek_pool';

/**
 * PostHog feature flag, false until flags load. Flags only hide UI: anything
 * that moves money or unlocks content is still enforced in Postgres.
 */
let watching = false;
let lastReload = 0;

/** PostHog only fetches flags at launch; refetch on foreground so flag changes land without a cold start. */
function reloadOnForeground(): void {
  if (watching) return;
  watching = true;
  AppState.addEventListener('change', (state) => {
    if (state !== 'active' || Date.now() - lastReload < 60_000) return;
    lastReload = Date.now();
    getPostHog()?.reloadFeatureFlags();
  });
}

/** Launched flags: on for everyone regardless of PostHog (D57). */
const ALWAYS_ON: readonly FlagKey[] = ['bounties', 'peek_pool'];

export function useFlag(key: FlagKey): boolean {
  const launched = ALWAYS_ON.includes(key);
  const [on, setOn] = useState(() => launched || getPostHog()?.isFeatureEnabled(key) === true);

  useEffect(() => {
    const client = getPostHog();
    if (launched || !client) return;
    reloadOnForeground();
    setOn(client.isFeatureEnabled(key) === true);
    return client.onFeatureFlags(() => setOn(client.isFeatureEnabled(key) === true));
  }, [key, launched]);

  return on;
}

let lastSent = '';

/** Person properties that flag conditions target (no email or other PII). */
export function setFlagProperties(properties: { is_admin: boolean; plan: string | null }): void {
  try {
    const client = getPostHog();
    if (!client) return;
    const clean = { is_admin: properties.is_admin, plan: properties.plan ?? 'none' };
    const key = `${client.getDistinctId()}:${clean.is_admin}:${clean.plan}`;
    if (key === lastSent) return;
    lastSent = key;
    client.setPersonPropertiesForFlags(clean);
    client.identify(client.getDistinctId(), clean);
  } catch (error) {
    console.warn('[flags] set properties failed:', error);
  }
}
