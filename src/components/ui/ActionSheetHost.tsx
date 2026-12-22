import React, { useEffect, useState } from 'react';
import { Pressable, View } from 'react-native';

import { Sheet } from '@/components/ui/Sheet';
import { Txt } from '@/components/ui/Txt';
import { clearActionSheet, subscribeActionSheet, type ActionSheetRequest } from '@/lib/actionSheet';
import { useTheme } from '@/theme/ThemeProvider';
import { tc } from '@/theme/color';

type Pending = ActionSheetRequest & { resolve: (index: number) => void };

/** Android-only menu sheet. Mounted once in the root layout; iOS never opens it. */
export function ActionSheetHost() {
  const { c } = useTheme();
  const [request, setRequest] = useState<Pending | null>(null);

  useEffect(() => subscribeActionSheet(setRequest), []);

  const close = (index: number) => {
    const resolve = request?.resolve;
    clearActionSheet();
    setRequest(null);
    resolve?.(index);
  };

  const destructive = new Set(
    Array.isArray(request?.destructiveButtonIndex)
      ? request.destructiveButtonIndex
      : request?.destructiveButtonIndex != null
        ? [request.destructiveButtonIndex]
        : [],
  );

  return (
    <Sheet visible={!!request} onClose={() => close(request?.cancelButtonIndex ?? -1)} flush>
      <View style={{ paddingHorizontal: 16, paddingBottom: 8, gap: 6 }}>
        {request?.title ? (
          <Txt size={13} muted center style={{ paddingVertical: 6 }}>
            {request.title}
          </Txt>
        ) : null}
        {request?.message ? (
          <Txt size={12.5} muted center lh={1.4} style={{ paddingBottom: 4 }}>
            {request.message}
          </Txt>
        ) : null}
        {(request?.options ?? []).map((label, index) => {
          const isCancel = index === request?.cancelButtonIndex;
          const isDestructive = destructive.has(index);
          return (
            <Pressable
              key={`${index}-${label}`}
              onPress={() => close(index)}
              accessibilityRole="button"
              style={({ pressed }) => ({
                minHeight: 50,
                borderRadius: 14,
                paddingHorizontal: 16,
                justifyContent: 'center',
                backgroundColor: isCancel ? 'transparent' : pressed ? c.raised : c.surface,
                borderWidth: isCancel ? 0 : 1,
                borderColor: c.line,
              })}
            >
              <Txt
                size={16}
                weight={isCancel || isDestructive ? 700 : 500}
                center
                color={isDestructive ? tc('#FF4D4D', 'fg') : c.ink}
              >
                {label}
              </Txt>
            </Pressable>
          );
        })}
      </View>
    </Sheet>
  );
}
