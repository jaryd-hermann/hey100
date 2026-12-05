import { useEffect, useState } from 'react';

import { getPostHog } from './analytics';

export type FlagKey = 'bounties' | 'peek_pool';

/**
 * PostHog feature flag, false until flags load. Flags only hide UI: anything
 * that moves money or unlocks content is still enforced in Postgres.
 */
export function useFlag(key: FlagKey): boolean {
  const [on, setOn] = useState(() => getPostHog()?.isFeatureEnabled(key) === true);

  useEffect(() => {
    const client = getPostHog();
    if (!client) return;
    setOn(client.isFeatureEnabled(key) === true);
    return client.onFeatureFlags(() => setOn(client.isFeatureEnabled(key) === true));
  }, [key]);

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
