import { Redirect } from 'expo-router';
import React from 'react';

/** Bounties moved into Earn [E1]; old links land there. */
export default function BountiesTab() {
  return <Redirect href="/(tabs)/earn" />;
}
