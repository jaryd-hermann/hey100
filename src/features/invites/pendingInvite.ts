import * as SecureStore from 'expo-secure-store';
import { Alert } from 'react-native';

import { getSupabase } from '@/lib/supabase';

const KEY = 'htg.pendingInvite';

/** Asks for a code before sign-in, checks it, and keeps it until the account exists. */
export function promptInviteCode(): void {
  Alert.prompt('Invite code', 'Enter the code a founder shared with you.', async (value) => {
    const code = (value ?? '').trim().toUpperCase();
    if (!code) return;
    const { data } = (await getSupabase()?.rpc('invite_code_status', { p_code: code })) ?? {};
    const status = data as { valid?: boolean; inviter?: string | null } | null;
    if (!status?.valid) {
      Alert.alert('Code not found', 'Check the code and try again.');
      return;
    }
    await SecureStore.setItemAsync(KEY, code).catch(() => {});
    Alert.alert('Code saved', status.inviter ? `Invited by ${status.inviter}. Continue to sign in.` : 'Continue to sign in.');
  });
}

/** Redeems a saved code once signed in. Credits are granted later, on placement + subscription. */
export async function redeemPendingInvite(): Promise<void> {
  const code = await SecureStore.getItemAsync(KEY).catch(() => null);
  if (!code) return;
  const { error } = (await getSupabase()?.rpc('redeem_invite', { p_code: code })) ?? { error: null };
  if (!error) await SecureStore.deleteItemAsync(KEY).catch(() => {});
}
