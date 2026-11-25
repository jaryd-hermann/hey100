import React from 'react';
import { KeyboardAvoidingView, ScrollView, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';

import { Btn } from '@/components/ui/Btn';
import { Txt } from '@/components/ui/Txt';
import { useTheme } from '@/theme/ThemeProvider';

import { BackHeader } from './Rows';

/** Pushed edit form with a pinned Save button and an inline error. */
export function EditScreen({
  title,
  children,
  error,
  pending,
  disabled,
  onSave,
}: {
  title: string;
  children: React.ReactNode;
  error?: string | null;
  pending?: boolean;
  disabled?: boolean;
  onSave: () => void;
}) {
  const { c } = useTheme();
  const insets = useSafeAreaInsets();
  return (
    <KeyboardAvoidingView behavior="padding" style={{ flex: 1, backgroundColor: c.bg }}>
      <BackHeader title={title} />
      <ScrollView keyboardShouldPersistTaps="handled" contentContainerStyle={{ padding: 18, gap: 18 }}>
        {children}
      </ScrollView>
      <View style={{ paddingHorizontal: 18, paddingTop: 10, paddingBottom: insets.bottom + 12, gap: 10 }}>
        {error ? (
          <Txt size={13.5} color={c.danger} center>
            {error}
          </Txt>
        ) : null}
        <Btn label={pending ? 'Saving…' : 'Save'} variant="accent" size="lg" full onPress={onSave} disabled={disabled || pending} />
      </View>
    </KeyboardAvoidingView>
  );
}
