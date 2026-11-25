import { useQueryClient } from '@tanstack/react-query';
import { useRouter } from 'expo-router';
import React, { useState } from 'react';
import { View } from 'react-native';

import { Chip } from '@/components/ui/Chip';
import { Field } from '@/components/ui/Field';
import { Label } from '@/components/ui/Txt';
import { useMe, useRefreshMe } from '@/features/account/useMe';
import { ImageTile } from '@/features/onboarding/ImageTile';
import { pickSquareImage, uploadPublicImage } from '@/features/onboarding/uploadImage';
import { EditScreen } from '@/features/profile/EditScreen';
import { editSocial, SOCIALS, type Socials } from '@/features/profile/socials';
import { assertClean } from '@/lib/contentFilter';
import { getSupabase, publicUrl } from '@/lib/supabase';

/** [ME] → About: photo, name, bio, socials. */
export default function EditAbout() {
  const router = useRouter();
  const queryClient = useQueryClient();
  const me = useMe();
  const refresh = useRefreshMe();
  const profile = me.data?.profile;

  const [photo, setPhoto] = useState<string | null>(profile?.avatar_path ? publicUrl('avatars', profile.avatar_path) : null);
  const [localPhoto, setLocalPhoto] = useState<string | null>(null);
  const [name, setName] = useState(profile?.name ?? '');
  const [bio, setBio] = useState(profile?.bio ?? '');
  const [socials, setSocials] = useState<Socials>((profile?.socials as Socials) ?? {});
  const [pending, setPending] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const choosePhoto = async () => {
    const uri = await pickSquareImage().catch(() => null);
    if (!uri) return;
    setLocalPhoto(uri);
    setPhoto(uri);
  };

  const save = async () => {
    const db = getSupabase();
    if (!db || !profile) return;
    setPending(true);
    setError(null);
    try {
      assertClean(`${name} ${bio}`);
      const avatar_path = localPhoto ? await uploadPublicImage('avatars', profile.id, localPhoto) : profile.avatar_path;
      const { error: saveError } = await db.from('profiles').update({ name: name.trim(), bio: bio.trim(), socials, avatar_path }).eq('id', profile.id);
      if (saveError) throw new Error("Couldn't save. Try again.");
      await Promise.all([refresh(), queryClient.invalidateQueries({ queryKey: ['profile', profile.id] })]);
      router.back();
    } catch (caught) {
      setError(caught instanceof Error ? caught.message : "Couldn't save. Try again.");
    } finally {
      setPending(false);
    }
  };

  return (
    <EditScreen title="About" error={error} pending={pending} disabled={!photo || !name.trim()} onSave={() => void save()}>
      <View style={{ flexDirection: 'row', gap: 16, alignItems: 'center' }}>
        <ImageTile uri={photo} shape="round" onPress={() => void choosePhoto()} />
        <Field style={{ flex: 1 }} label="Name" value={name} onChangeText={setName} max={60} placeholder="Your name" autoComplete="name" />
      </View>
      <Field label="Bio" value={bio} onChangeText={setBio} max={160} multiline minHeight={96} placeholder="What you do, in a line or two" />
      <View style={{ gap: 10 }}>
        <Label>Socials</Label>
        <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
          {SOCIALS.map(({ id, label }) => (
            <Chip
              key={id}
              label={socials[id] ? `${label} · ${socials[id]}` : `+ ${label}`}
              tone={socials[id] ? 'verified' : 'default'}
              onPress={() => editSocial(id, label, socials, setSocials)}
            />
          ))}
        </View>
      </View>
    </EditScreen>
  );
}
