import type { BottomTabBarProps } from '@react-navigation/bottom-tabs';
import * as Haptics from 'expo-haptics';
import { Redirect, Tabs } from 'expo-router';
import React, { useEffect, useRef } from 'react';
import { Animated, PanResponder, Pressable, View } from 'react-native';

import { BootScreen } from '@/components/brand/BootScreen';
import {
  BountiesIcon,
  ChatsIcon,
  QuestionsIcon,
  TldrIcon,
  type TabIconProps,
} from '@/components/brand/TabIcons';
import { Glass } from '@/components/ui/Glass';
import { nextRoute, useMe } from '@/features/account/useMe';
import { useAuth } from '@/features/auth/AuthProvider';
import { useFlag } from '@/lib/flags';
import { layout } from '@/theme/tokens';
import { tc } from '@/theme/color';
import { useTheme } from '@/theme/ThemeProvider';

const TABS: { name: string; label: string; Icon: React.FC<TabIconProps> }[] = [
  { name: 'chats', label: 'Chats', Icon: ChatsIcon },
  { name: 'questions', label: 'History', Icon: QuestionsIcon },
  { name: 'tldr', label: 'TLDR', Icon: TldrIcon },
  { name: 'earn', label: 'Earn', Icon: BountiesIcon },
];

/** Signed in, onboarded and on a plan; anything else goes back through the gates. */
export default function TabsLayout() {
  const { session, restoring } = useAuth();
  const me = useMe();
  const bounties = useFlag('bounties');
  const pool = useFlag('peek_pool');

  if (restoring) return <BootScreen />;
  if (!session) return <Redirect href="/welcome" />;
  if (me.isError) return <BootScreen onRetry={() => void me.refetch()} />;
  if (me.data === undefined) return <BootScreen />;
  if (me.data === null) return <Redirect href="/welcome" />;
  const gate = nextRoute(me.data);
  if (gate !== '/(tabs)/chats') return <Redirect href={gate} />;

  return (
    <Tabs
      tabBar={(props) => (
        <TabBar {...props} hidden={bounties || pool ? ['bounties'] : ['bounties', 'earn']} />
      )}
      screenOptions={{ headerShown: false }}
    >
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
function TabBar({ state, navigation, hidden }: BottomTabBarProps & { hidden: string[] }) {
  useTheme();
  const routes = state.routes.filter(
    (r) => !hidden.includes(r.name) && TABS.some((t) => t.name === r.name),
  );
  const focusedKey = state.routes[state.index]?.key;
  const index = Math.max(
    0,
    routes.findIndex((r) => r.key === focusedKey),
  );
  const slide = useRef(new Animated.Value(index)).current;
  const navRef = useRef(navigation);
  const routesRef = useRef(routes);
  navRef.current = navigation;
  routesRef.current = routes;

  useEffect(() => {
    Animated.spring(slide, { toValue: index, ...SPRING }).start();
  }, [slide, index]);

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
              backgroundColor: tc('#FFFFFF', 'bg'),
              transform: [{ translateX: Animated.multiply(slide, SLOT) }],
            }}
          />
          {routes.map((route) => {
            const tab = TABS.find((t) => t.name === route.name);
            if (!tab) return null;
            const focused = route.key === focusedKey;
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
