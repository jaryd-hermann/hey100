import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as Haptics from 'expo-haptics';
import { Redirect, Tabs } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, Pressable, View } from 'react-native';

import { BootScreen } from '@/components/brand/BootScreen';
import { ChatsIcon, QuestionsIcon, TldrIcon, type TabIconProps } from '@/components/brand/TabIcons';
import { Glass } from '@/components/ui/Glass';
import { nextRoute, useMe } from '@/features/account/useMe';
import { useAuth } from '@/features/auth/AuthProvider';
import { layout } from '@/theme/tokens';

const TABS: { name: string; label: string; Icon: React.FC<TabIconProps> }[] = [
  { name: 'chats', label: 'Chats', Icon: ChatsIcon },
  { name: 'questions', label: 'Past questions', Icon: QuestionsIcon },
  { name: 'tldr', label: 'TLDR', Icon: TldrIcon },
];

/** Signed in, onboarded and on a plan; anything else goes back through the gates. */
export default function TabsLayout() {
  const { session, restoring } = useAuth();
  const me = useMe();

  if (restoring) return <BootScreen />;
  if (!session) return <Redirect href="/welcome" />;
  if (me.isError) return <BootScreen onRetry={() => void me.refetch()} />;
  if (me.data === undefined) return <BootScreen />;
  if (me.data === null) return <Redirect href="/welcome" />;
  const gate = nextRoute(me.data);
  if (gate !== '/(tabs)/chats') return <Redirect href={gate} />;

  return (
    <Tabs tabBar={(props) => <TabBar {...props} />} screenOptions={{ headerShown: false }}>
      {TABS.map((tab) => (
        <Tabs.Screen key={tab.name} name={tab.name} options={{ title: tab.label }} />
      ))}
    </Tabs>
  );
}

const PADDING = 6;
const SLOT = 76;
const TILE_W = 60;
const TILE_H = 40;
const SPRING = { useNativeDriver: true, damping: 18, stiffness: 190, mass: 0.9 } as const;

/** Floating glass pill (as on Hey100) with a yellow tile that slides between tabs; swipe or tap. */
function TabBar({ state, navigation }: BottomTabBarProps) {
  const slide = useRef(new Animated.Value(state.index)).current;
  const navRef = useRef(navigation);
  const routesRef = useRef(state.routes);
  navRef.current = navigation;
  routesRef.current = state.routes;

  useEffect(() => {
    Animated.spring(slide, { toValue: state.index, ...SPRING }).start();
  }, [slide, state.index]);

  const pan = useRef(
    PanResponder.create({
      onMoveShouldSetPanResponder: (_, g) =>
        Math.abs(g.dx) > 10 && Math.abs(g.dx) > Math.abs(g.dy) * 1.2,
      onPanResponderMove: (e) => {
        const last = routesRef.current.length - 1;
        slide.setValue(
          Math.max(0, Math.min(last, (e.nativeEvent.locationX - PADDING - SLOT / 2) / SLOT)),
        );
      },
      onPanResponderRelease: (e) => {
        const last = routesRef.current.length - 1;
        const next = Math.max(
          0,
          Math.min(last, Math.round((e.nativeEvent.locationX - PADDING - SLOT / 2) / SLOT)),
        );
        const route = routesRef.current[next];
        if (route) {
          Haptics.selectionAsync().catch(() => {});
          navRef.current.navigate(route.name);
        }
        Animated.spring(slide, { toValue: next, ...SPRING }).start();
      },
    }),
  ).current;

  return (
    <View
      pointerEvents="box-none"
      style={{
        position: 'absolute',
        left: 0,
        right: 0,
        bottom: layout.tabBarBottom,
        alignItems: 'center',
      }}
    >
      <Glass radius={18} intensity={55}>
        <View
          {...pan.panHandlers}
          style={{
            height: layout.tabBarHeight,
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: PADDING,
          }}
        >
          <Animated.View
            pointerEvents="none"
            style={{
              position: 'absolute',
              left: PADDING + (SLOT - TILE_W) / 2,
              top: (layout.tabBarHeight - TILE_H) / 2,
              width: TILE_W,
              height: TILE_H,
              borderRadius: 12,
              backgroundColor: '#FFFFFF',
              transform: [{ translateX: Animated.multiply(slide, SLOT) }],
            }}
          />
          {state.routes.map((route, index) => {
            const tab = TABS.find((t) => t.name === route.name);
            if (!tab) return null;
            const focused = state.index === index;
            return (
              <Pressable
                key={route.key}
                accessibilityRole="tab"
                accessibilityState={{ selected: focused }}
                accessibilityLabel={tab.label}
                onPress={() => {
                  Haptics.selectionAsync().catch(() => {});
                  if (!focused) navigation.navigate(route.name);
                }}
                style={{
                  width: SLOT,
                  height: '100%',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <tab.Icon size={22} active={focused} />
              </Pressable>
            );
          })}
        </View>
      </Glass>
    </View>
  );
}
