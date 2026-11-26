import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { View } from 'react-native';

const STRIPE = require('../../../assets/images/stripe-icon.png');
const REVENUECAT = require('../../../assets/images/revenuecat-icon.png');

export type RevenueProvider = 'stripe' | 'revenuecat' | 'github';

/** Rounded-square brand tile for a revenue connection. */
export function ProviderLogo({ provider, size = 40 }: { provider: RevenueProvider; size?: number }) {
  const tile = { width: size, height: size, borderRadius: size / 4 };
  if (provider === 'github') {
    return (
      <View style={[tile, { backgroundColor: '#111111', alignItems: 'center', justifyContent: 'center' }]}>
        <Ionicons name="logo-github" size={size * 0.6} color="#FFFFFF" />
      </View>
    );
  }
  return <Image source={provider === 'stripe' ? STRIPE : REVENUECAT} style={tile} contentFit="cover" />;
}
