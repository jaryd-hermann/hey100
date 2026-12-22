import { Redirect, Stack } from 'expo-router';
import React from 'react';

import { useAuth } from '@/features/auth/AuthProvider';
import { ForceDark } from '@/theme/ThemeProvider';
import { palettes } from '@/theme/tokens';

export default function OnboardingLayout() {
  const { session, restoring } = useAuth();
  if (!restoring && !session) return <Redirect href="/welcome" />;

  return (
    <ForceDark>
      <Stack
        screenOptions={{
          headerShown: false,
          animation: 'slide_from_right',
          contentStyle: { backgroundColor: palettes.dark.bg },
        }}
      />
    </ForceDark>
  );
}
