import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Field } from '@/components/ui/Field';
import { Label, Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { ImageTile } from '@/features/onboarding/ImageTile';
import { StepButton, StepScreen } from '@/features/onboarding/StepScreen';
import { pickSquareImage, uploadPublicImage } from '@/features/onboarding/uploadImage';
import { useCategories } from '@/features/onboarding/useReference';
import { assertClean } from '@/lib/contentFilter';
import { getSupabase, publicUrl } from '@/lib/supabase';

function normalizeUrl(value: string): string {
  const trimmed = value.trim();
  if (!trimmed) return '';
  return /^https?:\/\//i.test(trimmed) ? trimmed : `https://${trimmed}`;
}

/** [R1] What are you building? The category decides which group you join. */
export default function Product() {
  const router = useRouter();
  const me = useMe();
  const refresh = useRefreshMe();
  const categories = useCategories();
  const product = me.data?.product;
  const userId = me.data?.profile.id;

  const [icon, setIcon] = useState<string | null>(product?.icon_path ? publicUrl('product-icons', product.icon_path) : null);
  const [localIcon, setLocalIcon] = useState<string | null>(null);
  const [name, setName] = useState(product?.name ?? '');
  const [oneLiner, setOneLiner] = useState(product?.one_liner ?? '');
  const [url, setUrl] = useState(product?.url ?? '');
  const [category, setCategory] = useState<string | null>(product?.category ?? null);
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
    if (!db || !userId || !category) return;
    setPending(true);
    setError(null);
    try {
      assertClean(`${name} ${oneLiner}`);
      const icon_path = localIcon ? await uploadPublicImage('product-icons', userId, localIcon) : (product?.icon_path ?? null);
      const { error: saveError } = await db.from('products').upsert(
        { user_id: userId, name: name.trim(), one_liner: oneLiner.trim(), url: normalizeUrl(url), category, icon_path },
        { onConflict: 'user_id' },
      );
      if (saveError) throw new Error("Couldn't save your product. Try again.");
      await refresh();
      router.push('/onboarding/revenue');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save your product. Try again.");
    } finally {
      setPending(false);
    }
  };

  const ready = name.trim().length > 0 && Boolean(category);

  return (
    <StepScreen
      step="product"
      title="What are you building?"
      subtitle="Your category decides which group chat you join."
      footer={
        <>
          {error ? (
            <Txt size={13.5} color="#FF6B61" center>
              {error}
            </Txt>
          ) : null}
          <StepButton step="product" label="Continue" disabled={!ready} pending={pending} onPress={() => void save()} />
        </>
      }
    >
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <ImageTile uri={icon} shape="square" onPress={() => void chooseIcon()} />
        <Field style={{ flex: 1 }} label="Product name" value={name} onChangeText={setName} max={60} placeholder="Acme" />
      </View>

      <Field label="One-liner" value={oneLiner} onChangeText={setOneLiner} max={80} placeholder="What it does, in one line" />
      <Field
        label="Link"
        value={url}
        onChangeText={setUrl}
        placeholder="acme.com"
        keyboardType="url"
        autoCapitalize="none"
        autoCorrect={false}
      />

      <View style={{ gap: 10 }}>
        <Label>Category</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(categories.data ?? []).map((item) => (
            <Chip
              key={item.slug}
              label={item.label}
              tone={category === item.slug ? 'verified' : 'default'}
              onPress={() => setCategory(item.slug)}
            />
          ))}
        </View>
      </View>
    </StepScreen>
  );
}
