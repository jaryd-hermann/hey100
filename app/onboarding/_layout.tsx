import { Redirect, Stack } from 'expo-router';
import React from 'react';

import { useAuth } from '@/features/auth/AuthProvider';

export default function OnboardingLayout() {
  const { session, restoring } = useAuth();
  if (!restoring && !session) return <Redirect href="/welcome" />;

  return <Stack screenOptions={{ headerShown: false, animation: 'slide_from_right' }} />;
}
