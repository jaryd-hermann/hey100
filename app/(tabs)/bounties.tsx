import { Redirect } from 'expo-router';
import React from 'react';

import { Board } from '@/features/bounties/Board';
import { useFlag } from '@/lib/flags';

/** Bounties tab, only in the tab bar while the `bounties` flag is on. */
export default function BountiesTab() {
  const on = useFlag('bounties');
  if (!on) return <Redirect href="/(tabs)/chats" />;
  return <Board inTab />;
}
