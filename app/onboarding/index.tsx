import { Redirect } from 'expo-router';
import React from 'react';

import { BootScreen } from '@/components/brand/BootScreen';
import { useMe } from '@/features/account/useMe';
import { STEP_ROUTE, stepFor } from '@/features/onboarding/steps';

/** Resumes onboarding at the first step the account hasn't finished. */
export default function OnboardingIndex() {
  const me = useMe();
  if (me.isError) return <BootScreen onRetry={() => void me.refetch()} />;
  if (!me.data) return <BootScreen />;
  return <Redirect href={STEP_ROUTE[stepFor(me.data)]} />;
}
