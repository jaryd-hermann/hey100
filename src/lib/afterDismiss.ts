import { useCallback, useEffect, useRef } from 'react';
import { Platform } from 'react-native';

/** Longest a closing Sheet or menu takes to leave the screen, plus slack. */
const FALLBACK_MS = 700;

/**
 * Run a task once the modal that is closing has gone.
 * iOS presents one view controller at a time: a Modal, Alert or share sheet
 * opened while another modal is still dismissing fails to present and can
 * leave an invisible modal over the screen that swallows every tap.
 * Pass `flush` to the closing modal's `onDismiss` / Sheet `onClosed`.
 */
export function useAfterDismiss() {
  const pending = useRef<(() => void) | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | null>(null);

  const flush = useCallback(() => {
    if (timer.current) clearTimeout(timer.current);
    timer.current = null;
    const task = pending.current;
    pending.current = null;
    task?.();
  }, []);

  const later = useCallback(
    (task: () => void) => {
      if (Platform.OS !== 'ios') {
        task();
        return;
      }
      pending.current = task;
      if (timer.current) clearTimeout(timer.current);
      timer.current = setTimeout(flush, FALLBACK_MS);
    },
    [flush],
  );

  useEffect(
    () => () => {
      if (timer.current) clearTimeout(timer.current);
    },
    [],
  );

  return { later, flush };
}
