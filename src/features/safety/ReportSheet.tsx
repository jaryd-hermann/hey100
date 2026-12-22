import { Ionicons } from '@expo/vector-icons';
import { useQueryClient } from '@tanstack/react-query';
import React, { useState } from 'react';
import { ActivityIndicator, Pressable, TextInput, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { useToast } from '@/components/ui/Toast';
import { Txt } from '@/components/ui/Txt';
import { report, type ReportReason, type ReportTarget } from '@/features/chat/api';
import { useTheme } from '@/theme/ThemeProvider';
import { tc } from '@/theme/color';

const REASONS: { id: ReportReason; label: string }[] = [
  { id: 'spam', label: 'Spam or self-promotion' },
  { id: 'fake_revenue', label: 'Fake revenue' },
  { id: 'harassment', label: 'Harassment or hate' },
  { id: 'sharing_outside', label: 'Sharing the group outside htg.chat' },
  { id: 'other', label: 'Something else' },
];

const NOUN: Record<ReportTarget, string> = {
  user: 'person',
  message: 'message',
  dm_message: 'message',
  group: 'group',
  question: 'question',
};

/** [C9] Report. Reviewed within 24 hours (Guideline 1.2). */
export function ReportSheet({
  target,
  onClose,
}: {
  target: { type: ReportTarget; id: string } | null;
  onClose: () => void;
}) {
  const { c } = useTheme();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [reason, setReason] = useState<ReportReason | null>(null);
  const [note, setNote] = useState('');
  const [sending, setSending] = useState(false);

  const close = () => {
    setReason(null);
    setNote('');
    onClose();
  };

  const submit = async () => {
    if (!target || !reason) return;
    setSending(true);
    try {
      await report(target.type, target.id, reason, note.trim() || undefined);
      await queryClient.invalidateQueries({ queryKey: ['reports'] });
      toast('Thanks. We review reports within 24 hours.');
      close();
    } catch {
      toast('Could not send the report. Try again.');
    } finally {
      setSending(false);
    }
  };

  return (
    <Sheet visible={!!target} onClose={close}>
      <View style={{ gap: 14 }}>
        <Txt font="mono" size={18} weight={500}>
          Report this {target ? NOUN[target.type] : ''}
        </Txt>
        <Txt size={14} muted lh={1.4}>
          Reports are private. We review every one within 24 hours and remove content or people that
          break the rules.
        </Txt>
        <View style={{ gap: 8 }}>
          {REASONS.map((r) => {
            const on = reason === r.id;
            return (
              <Pressable
                key={r.id}
                onPress={() => setReason(r.id)}
                accessibilityRole="radio"
                accessibilityState={{ selected: on }}
                style={{
                  flexDirection: 'row',
                  alignItems: 'center',
                  justifyContent: 'space-between',
                  padding: 14,
                  borderRadius: 14,
                  backgroundColor: on ? c.soft : c.raised,
                  borderWidth: 1,
                  borderColor: on ? c.accent : c.line,
                }}
              >
                <Txt size={15} weight={on ? 600 : 400}>
                  {r.label}
                </Txt>
                {on ? <Ionicons name="checkmark-circle" size={18} color={c.accent} /> : null}
              </Pressable>
            );
          })}
        </View>
        {reason ? (
          <TextInput
            value={note}
            onChangeText={setNote}
            placeholder="Anything we should know? (optional)"
            placeholderTextColor={c.muted}
            multiline
            maxLength={1000}
            style={{
              color: c.ink,
              fontSize: 15,
              minHeight: 70,
              padding: 12,
              borderRadius: 14,
              backgroundColor: c.raised,
            }}
          />
        ) : null}
        <Pressable
          onPress={() => void submit()}
          disabled={!reason || sending}
          accessibilityRole="button"
          style={{
            height: 50,
            borderRadius: 25,
            alignItems: 'center',
            justifyContent: 'center',
            backgroundColor: reason ? c.danger : c.raised,
          }}
        >
          {sending ? (
            <ActivityIndicator color={tc('#fff', 'fg')} />
          ) : (
            <Txt size={16} weight={700} color={reason ? tc('#FFFFFF', 'fg') : c.muted}>
              Send report
            </Txt>
          )}
        </Pressable>
      </View>
    </Sheet>
  );
}
