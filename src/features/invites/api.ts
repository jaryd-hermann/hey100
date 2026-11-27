import { useQuery } from '@tanstack/react-query';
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
  code: string | null;
  /** D31: the shared launch code is the only valid one for now. */
  demo: boolean;
  credits_per_join: number;
  credits_earned: number;
  credits_left: number;
  people: InvitePerson[];
};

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
    ? `Join me on htg.chat, where verified founders answer one question a day. My invite code: ${code} ${inviteLink(code)}`
    : 'Join me on htg.chat, where verified founders answer one question a day.';
}

export const shareInvite = async (code: string | null) => {
  const result = await Share.share({ message: inviteMessage(code) });
  if (result.action === Share.sharedAction) captureEvent('invite_shared');
  return result;
};
