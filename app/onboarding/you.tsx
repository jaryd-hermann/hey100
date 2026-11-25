import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { Alert, View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Field } from '@/components/ui/Field';
import { Label, Txt } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { ImageTile } from '@/features/onboarding/ImageTile';
import { StepButton, StepScreen } from '@/features/onboarding/StepScreen';
import { pickSquareImage, uploadPublicImage } from '@/features/onboarding/uploadImage';
import { assertClean } from '@/lib/contentFilter';
import { getSupabase, publicUrl } from '@/lib/supabase';

const SOCIALS = [
  { id: 'instagram', label: 'Instagram' },
  { id: 'x', label: 'X' },
  { id: 'tiktok', label: 'TikTok' },
  { id: 'substack', label: 'Substack' },
  { id: 'linkedin', label: 'LinkedIn' },
] as const;

/** [O6] Who are you? Photo and name are required; bio and socials are optional. */
export default function You() {
  const router = useRouter();
  const me = useMe();
  const refresh = useRefreshMe();
  const profile = me.data?.profile;

  const [photo, setPhoto] = useState<string | null>(profile?.avatar_path ? publicUrl('avatars', profile.avatar_path) : null);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [name, setName] = useState(profile?.name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [socials, setSocials] = useState<Record<string, string>>((profile?.socials as Record<string, string>) ?? {});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choosePhoto = async () => {
    const uri = await pickSquareImage().catch(() => null);
    if (!uri) return;
    setLocalPhoto(uri);
    setPhoto(uri);
  };

  const editSocial = (id: string, label: string) => {
    Alert.prompt(
      label,
      'Your handle or profile link.',
      [
        ...(socials[id] ? [{ text: 'Remove', style: 'destructive' as const, onPress: () => setSocials(({ [id]: _, ...rest }) => rest) }] : []),
        { text: 'Cancel', style: 'cancel' },
        {
          text: 'Save',
          onPress: (value?: string) => {
            const handle = (value ?? '').trim().replace(/^@/, '');
            setSocials((prev) => (handle ? { ...prev, [id]: handle.slice(0, 100) } : prev));
          },
        },
      ],
      'plain-text',
      socials[id] ?? '',
    );
  };

  const save = async () => {
    const db = getSupabase();
    if (!db || !profile) return;
    setPending(true);
    setError(null);
    try {
      assertClean(`${name} ${bio}`);
      const avatar_path = localPhoto ? await uploadPublicImage('avatars', profile.id, localPhoto) : profile.avatar_path;
      const { error: saveError } = await db
        .from('profiles')
        .update({ name: name.trim(), bio: bio.trim(), socials, avatar_path })
        .eq('id', profile.id);
      if (saveError) throw new Error("Couldn't save your profile. Try again.");
      await refresh();
      router.push('/onboarding/product');
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save your profile. Try again.");
    } finally {
      setPending(false);
    }
  };

  const ready = Boolean(photo) && name.trim().length > 0;

  return (
    <StepScreen
      step="you"
      title="Who are you?"
      subtitle="This is what founders in your group see."
      footer={
        <>
          {error ? (
            <Txt size={13.5} color="#FF6B61" center>
              {error}
            </Txt>
          ) : null}
          <StepButton step="you" label="Continue" disabled={!ready} pending={pending} onPress={() => void save()} />
        </>
      }
    >
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <ImageTile uri={photo} shape="round" onPress={() => void choosePhoto()} />
        <Field style={{ flex: 1 }} label="Name" value={name} onChangeText={setName} max={60} placeholder="Your name" autoComplete="name" />
      </View>

      <Field label="Bio" value={bio} onChangeText={setBio} max={160} multiline minHeight={96} placeholder="What you do, in a line or two" />

      <View style={{ gap: 10 }}>
        <Label>Socials</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SOCIALS.map(({ id, label }) =>
            socials[id] ? (
              <Chip
                key={id}
                label={`${label} · ${socials[id]}`}
                tone="verified"
                onPress={() => editSocial(id, label)}
              />
            ) : (
              <Chip key={id} label={`+ ${label}`} tone="white" onPress={() => editSocial(id, label)} />
            ),
          )}
        </View>
      </View>
    </StepScreen>
  );
}
