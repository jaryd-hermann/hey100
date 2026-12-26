import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Animated, Easing, StyleSheet, View, type LayoutChangeEvent } from 'react-native';
import Svg, { Path } from 'react-native-svg';

const PAD = 6;

type Props = {
  /** Single solid outline colour, e.g. `#FF00FF` or `#00FF00`. */
  color: string;
  /** Pill corner radius matching the wrapped CTA. */
  radius?: number;
  /** Stroke thickness in px. */
  strokeWidth?: number;
  /** When false, the outline stays hidden until activated. */
  active?: boolean;
  /** Milliseconds to draw from center top all the way around to a complete solid outline. */
  duration?: number;
  children: React.ReactNode;
};

/**
 * Single-color outline that starts at center top and draws clockwise around a pill CTA
 * until it completes into a solid outline.
 */
export function LaserOutline({
  color,
  radius = 28,
  strokeWidth = 3,
  active = true,
  duration = 3000,
  children,
}: Props) {
  const [size, setSize] = useState({ w: 0, h: 0 });
  const pathRef = useRef<Path>(null);
  const progress = useRef(new Animated.Value(0)).current;
  const opacity = useRef(new Animated.Value(active ? 1 : 0)).current;

  const onLayout = (e: LayoutChangeEvent) => {
    const { width, height } = e.nativeEvent.layout;
    if (Math.abs(width - size.w) > 0.5 || Math.abs(height - size.h) > 0.5) {
      setSize({ w: width, h: height });
    }
  };

  const geom = useMemo(() => {
    if (size.w <= 0 || size.h <= 0) return null;
    const inset = strokeWidth / 2;
    const x0 = PAD - inset;
    const y0 = PAD - inset;
    const bw = size.w + strokeWidth;
    const bh = size.h + strokeWidth;
    const r = Math.min(radius + inset, bh / 2, bw / 2);
    const cx = x0 + bw / 2;
    const right = x0 + bw;
    const bottom = y0 + bh;
    const straightX = Math.max(0, bw - 2 * r);
    const straightY = Math.max(0, bh - 2 * r);
    const perimeter = 2 * straightX + 2 * straightY + 2 * Math.PI * r;
    const d = [
      `M ${cx} ${y0}`,
      `L ${right - r} ${y0}`,
      `A ${r} ${r} 0 0 1 ${right} ${y0 + r}`,
      `L ${right} ${bottom - r}`,
      `A ${r} ${r} 0 0 1 ${right - r} ${bottom}`,
      `L ${x0 + r} ${bottom}`,
      `A ${r} ${r} 0 0 1 ${x0} ${bottom - r}`,
      `L ${x0} ${y0 + r}`,
      `A ${r} ${r} 0 0 1 ${x0 + r} ${y0}`,
      `L ${cx} ${y0}`,
    ].join(' ');

    return {
      d,
      perimeter,
      svgW: size.w + PAD * 2,
      svgH: size.h + PAD * 2,
    };
  }, [size.w, size.h, radius, strokeWidth]);

  useEffect(() => {
    Animated.timing(opacity, {
      toValue: active ? 1 : 0,
      duration: 160,
      useNativeDriver: true,
    }).start();
  }, [active, opacity]);

  useEffect(() => {
    if (!geom) return;
    const { perimeter } = geom;

    if (!active) {
      progress.setValue(0);
      pathRef.current?.setNativeProps({ strokeDashoffset: perimeter });
      return;
    }

    const apply = (p: number) => {
      pathRef.current?.setNativeProps({ strokeDashoffset: perimeter * (1 - p) });
    };

    progress.setValue(0);
    apply(0);
    const id = progress.addListener(({ value }) => apply(value));
    const run = Animated.timing(progress, {
      toValue: 1,
      duration,
      easing: Easing.inOut(Easing.cubic),
      useNativeDriver: false,
    });
    run.start();
    return () => {
      run.stop();
      progress.removeListener(id);
    };
  }, [active, duration, geom, progress]);

  return (
    <View onLayout={onLayout} style={styles.wrap}>
      {children}
      {geom ? (
        <Animated.View
          pointerEvents="none"
          style={[
            styles.overlay,
            { width: geom.svgW, height: geom.svgH, opacity },
          ]}
        >
          <Svg width={geom.svgW} height={geom.svgH}>
            <Path
              ref={pathRef}
              d={geom.d}
              fill="none"
              stroke={color}
              strokeWidth={strokeWidth}
              strokeLinecap="round"
              strokeDasharray={`${geom.perimeter} ${geom.perimeter}`}
              strokeDashoffset={geom.perimeter}
            />
          </Svg>
        </Animated.View>
      ) : null}
    </View>
  );
}

const styles = StyleSheet.create({
  wrap: {
    position: 'relative',
    overflow: 'visible',
  },
  overlay: {
    position: 'absolute',
    left: -PAD,
    top: -PAD,
  },
});
