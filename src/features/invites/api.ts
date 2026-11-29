import { useQuery } from '@tanstack/react-query';
import * as Clipboard from 'expo-clipboard';
import { Share } from 'react-native';

import { captureEvent } from '@/lib/analytics';
import { inviteLink } from '@/lib/links';
import { getSupabase } from '@/lib/supabase';

export type InvitePerson = {
  id: string;
  name: string | null;
  avatar_path: string | null;
  product_name: string | null;
  /** Only once they've joined (verified band). */
  band_label: string | null;
  joined_at: string | null;
  redeemed_at: string;
};

export type MyInvites = {
  /** Your personal code (D40); null until you can invite. */
  code: string | null;
  /** D41: only placed, paying members can invite. */
  blocker: InviteBlocker | null;
  credits_per_join: number;
  credits_earned: number;
  credits_left: number;
  people: InvitePerson[];
};

export type InviteBlocker = 'not_placed' | 'no_plan';

export function blockerText(blocker: InviteBlocker): string {
  return blocker === 'not_placed'
    ? 'You can invite founders once you\u2019re placed in your group and subscribed.'
    : 'You can invite founders once you\u2019re subscribed. Your code unlocks with any plan.';
}

export const INVITES_KEY = ['invites'] as const;

export function useMyInvites() {
  return useQuery({
    queryKey: INVITES_KEY,
    queryFn: async () => {
      const { data, error } = await getSupabase()!.rpc('my_invites');
      if (error) throw error;
      return data as unknown as MyInvites;
    },
  });
}

export function inviteMessage(code: string | null): string {
  return code
    ? `Join me on htg.chat, where verified founders answer one question a day. It's invite-only, so here's mine: ${code} ${inviteLink(code)}`
    : 'Join me on htg.chat, where verified founders answer one question a day.';
}

export const shareInvite = async (code: string | null) => {
  const result = await Share.share({ message: inviteMessage(code) });
  if (result.action === Share.sharedAction) captureEvent('invite_shared', { method: 'share' });
  return result;
};

export const copyInvite = async (code: string, what: 'link' | 'code') => {
  await Clipboard.setStringAsync(what === 'link' ? inviteLink(code) : code);
  captureEvent('invite_shared', { method: what === 'link' ? 'copy_link' : 'copy_code' });
};
