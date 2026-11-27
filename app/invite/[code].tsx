import { Redirect, useLocalSearchParams } from 'expo-router';
import React from 'react';

import { useAuth } from '@/features/auth/AuthProvider';

/** Universal link /i/<code>: signed out → the code step with it filled in; signed in → home. */
export default function InviteLink() {
  const { code } = useLocalSearchParams<{ code: string }>();
  const { userId } = useAuth();
  if (userId) return <Redirect href="/" />;
  return (
    <Redirect href={{ pathname: '/welcome', params: { code: String(code ?? '').toUpperCase() } }} />
  );
}
