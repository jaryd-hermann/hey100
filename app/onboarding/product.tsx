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

/** [R1] What are you building? Up to two categories; the first one places you (D25). */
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
  const [picks, setPicks] = useState<string[]>(
    [product?.category, product?.category_2].filter((slug): slug is string => Boolean(slug)),
  );
  const category = picks[0] ?? null;
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const chooseIcon = async () => {
    const uri = await pickSquareImage().catch(() => null);
    if (!uri) return;
    setLocalIcon(uri);
    setIcon(uri);
  };

  const togglePick = (slug: string) =>
    setPicks((prev) => {
      if (prev.includes(slug)) return prev.filter((s) => s !== slug);
      return prev.length < 2 ? [...prev, slug] : [prev[0], slug];
    });

  const save = async () => {
    const db = getSupabase();
    if (!db || !userId || !category) return;
    setPending(true);
    setError(null);
    try {
      assertClean(`${name} ${oneLiner}`);
      const icon_path = localIcon ? await uploadPublicImage('product-icons', userId, localIcon) : (product?.icon_path ?? null);
      const { error: saveError } = await db.from('products').upsert(
        { user_id: userId, name: name.trim(), one_liner: oneLiner.trim(), url: normalizeUrl(url), category, category_2: picks[1] ?? null, icon_path },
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
      avoidKeyboardFooter={false}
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
        <ImageTile uri={icon} shape="square" badge="white" onPress={() => void chooseIcon()} />
        <Field style={{ flex: 1 }} label="Product name" value={name} onChangeText={setName} max={60} placeholder="Acme" />
      </View>

      <Field
        label="One-liner"
        value={oneLiner}
        onChangeText={(text) => setOneLiner(text.replace(/\s*\n\s*/g, ' '))}
        max={80}
        placeholder="What it does, in one line"
        multiline
        minHeight={76}
        submitBehavior="blurAndSubmit"
        returnKeyType="done"
      />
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
        <Label>Category · up to 2</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {(categories.data ?? []).map((item) => {
            const order = picks.indexOf(item.slug);
            return (
              <Chip
                key={item.slug}
                label={item.label}
                tone={order >= 0 ? 'verified' : 'default'}
                left={
                  order >= 0 && picks.length > 1 ? (
                    <Txt font="mono" size={12} weight={700} color="#0020A1">
                      {order + 1}
                    </Txt>
                  ) : undefined
                }
                onPress={() => togglePick(item.slug)}
              />
            );
          })}
        </View>
      </View>
    </StepScreen>
  );
}
