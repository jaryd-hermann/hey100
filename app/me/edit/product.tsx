import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Field } from '@/components/ui/Field';
import { Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { ImageTile } from '@/features/onboarding/ImageTile';
import { pickSquareImage, uploadPublicImage } from '@/features/onboarding/uploadImage';
import { EditScreen } from '@/features/profile/EditScreen';
import { assertClean } from '@/lib/contentFilter';
import { getSupabase, publicUrl } from '@/lib/supabase';

function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** [ME] → Product: icon, name, one-liner, link. Category changes from the profile (2/month). */
export default function EditProduct() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const refresh = useRefreshMe();
  const product = me.data?.product;
  const userId = me.data?.profile.id;

  const [icon, setIcon] = useState<string | null>(product?.icon_path ? publicUrl('product-icons', product.icon_path) : null);
  const [localIcon, setLocalIcon] = useState<string | null>(null);
  const [name, setName] = useState(product?.name ?? '');
  const [oneLiner, setOneLiner] = useState(product?.one_liner ?? '');
  const [url, setUrl] = useState(product?.url ?? '');
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseIcon = async () => {
    const uri = await pickSquareImage().catch(() => null);
    if (!uri) return;
    setLocalIcon(uri);
    setIcon(uri);
  };

  const save = async () => {
    const db = getSupabase();
    if (!db || !userId || !product) return;
    setPending(true);
    setError(null);
    try {
      assertClean(`${name} ${oneLiner}`);
      const icon_path = localIcon ? await uploadPublicImage('product-icons', userId, localIcon) : product.icon_path;
      const { error: saveError } = await db
        .from('products')
        .update({ name: name.trim(), one_liner: oneLiner.trim(), url: normalizeUrl(url), icon_path })
        .eq('user_id', userId);
      if (saveError) throw new Error("Couldn't save your product. Try again.");
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['profile', userId] })]);
      router.back();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save your product. Try again.");
    } finally {
      setPending(false);
    }
  };

  if (!product) {
    return (
      <EditScreen title="Product" disabled onSave={() => {}}>
        <Txt muted center>
          Finish onboarding to add your product.
        </Txt>
      </EditScreen>
    );
  }

  return (
    <EditScreen title="Product" error={error} pending={pending} disabled={!name.trim()} onSave={() => void save()}>
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <ImageTile uri={icon} shape="square" onPress={() => void chooseIcon()} />
        <Field style={{ flex: 1 }} label="Product name" value={name} onChangeText={setName} max={60} placeholder="Acme" />
      </View>
      <Field label="One-liner" value={oneLiner} onChangeText={setOneLiner} max={80} placeholder="What it does, in one line" />
      <Field label="Link" value={url} onChangeText={setUrl} placeholder="acme.com" keyboardType="url" autoCapitalize="none" autoCorrect={false} />
    </EditScreen>
  );
}
