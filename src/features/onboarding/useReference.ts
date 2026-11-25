import { useQuery } from '@tanstack/react-query';

import { getSupabase } from '@/lib/supabase';
import type { Tables } from '@/types/supabase';

/** Bands and categories change only by migration; cached briefly so a new migration shows up without a restart. */
function useTable<T>(key: string, load: () => Promise<T[]>) {
  return useQuery({ queryKey: ['reference', key], queryFn: load, staleTime: 5 * 60_000 });
}

export function useCategories() {
  return useTable<Tables<'categories'>>('categories', async () => {
    const { data, error } = await getSupabase()!.from('categories').select('*').eq('active', true).order('sort');
    if (error) throw error;
    return data;
  });
}

export function useBands() {
  return useTable<Tables<'bands'>>('bands', async () => {
    const { data, error } = await getSupabase()!.from('bands').select('*').order('sort');
    if (error) throw error;
    return data;
  });
}

export function useBandLabel(bandId: string | null | undefined): string | null {
  const bands = useBands();
  return bands.data?.find((band) => band.id === bandId)?.label ?? null;
}
