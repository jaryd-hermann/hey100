import { ActionSheetIOS, Platform } from 'react-native';

export type ActionSheetRequest = {
  title?: string;
  message?: string;
  options: string[];
  cancelButtonIndex?: number;
  destructiveButtonIndex?: number | number[];
};

type Pending = ActionSheetRequest & { resolve: (index: number) => void };

let pending: Pending | null = null;
let listener: ((next: Pending | null) => void) | null = null;

/** Android host calls this so the sheet can open. iOS never uses it. */
export function subscribeActionSheet(fn: (next: Pending | null) => void): () => void {
  listener = fn;
  if (pending) fn(pending);
  return () => {
    if (listener === fn) listener = null;
  };
}

export function clearActionSheet(): void {
  pending = null;
  listener?.(null);
}

/**
 * iOS keeps ActionSheetIOS (unchanged). Android opens the root ActionSheetHost
 * sheet so menus with more than three options still work (Alert is capped at 3).
 */
export function showActionSheet(
  options: ActionSheetRequest,
  callback: (buttonIndex: number) => void,
): void {
  if (Platform.OS === 'ios') {
    ActionSheetIOS.showActionSheetWithOptions(
      {
        title: options.title,
        message: options.message,
        options: options.options,
        cancelButtonIndex: options.cancelButtonIndex,
        destructiveButtonIndex: options.destructiveButtonIndex,
      },
      callback,
    );
    return;
  }

  pending = { ...options, resolve: callback };
  listener?.(pending);
}
