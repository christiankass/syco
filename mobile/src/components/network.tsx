import { useEffect, useState } from "react";
import { AccessibilityInfo, Animated, Easing, StyleSheet, View } from "react-native";
import Svg, { Circle, Path } from "react-native-svg";
import { colors } from "@/lib/theme";

type Point = [x: number, y: number];
/** Même dessin que le site (web/components/network.tsx) : un centre, des postes qui lui envoient leurs rapports. */
const width = 320, scale = width / 600, height = 540 * scale;
const hub: Point = [300, 270];
const posts: { at: Point; bend: Point; r: number }[] = [
  { at: [92, 96], bend: [210, 130], r: 9 },
  { at: [286, 48], bend: [330, 150], r: 6 },
  { at: [498, 104], bend: [380, 140], r: 10 },
  { at: [556, 292], bend: [430, 330], r: 7 },
  { at: [446, 470], bend: [340, 400], r: 9 },
  { at: [216, 492], bend: [220, 380], r: 7 },
  { at: [48, 344], bend: [160, 350], r: 10 },
];
/** Seuls ces postes restent visibles dans le bandeau. */
const senders = [6, 5, 4];
const steps = [0, 0.2, 0.4, 0.6, 0.8, 1];
const dot = 7, hubSize = 80 * scale;

const curve = (from: number, bend: number, to: number) => steps.map((t) => ((1 - t) ** 2 * from + 2 * t * (1 - t) * bend + t ** 2 * to) * scale - dot / 2);

/** Réseau de coordination, décoratif. Il reste immobile si le téléphone demande moins d'animations. */
export function Network() {
  const [clock] = useState(() => new Animated.Value(0));
  const [moving, setMoving] = useState(false);

  useEffect(() => {
    let shown = true;
    void AccessibilityInfo.isReduceMotionEnabled().then((reduced) => shown && setMoving(!reduced));
    const listener = AccessibilityInfo.addEventListener("reduceMotionChanged", (reduced) => setMoving(!reduced));
    return () => {
      shown = false;
      listener.remove();
    };
  }, []);
  useEffect(() => {
    if (!moving) return;
    const loop = Animated.loop(Animated.timing(clock, { toValue: 1, duration: 6000, easing: Easing.linear, useNativeDriver: true, isInteraction: false }));
    loop.start();
    return () => loop.stop();
  }, [clock, moving]);

  return (
    <View pointerEvents="none" accessibilityElementsHidden importantForAccessibility="no-hide-descendants" style={styles.network}>
      <Svg width={width} height={height} viewBox="0 0 600 540" fill="none">
        <Path d="M92 96L286 48L498 104L556 292L446 470L216 492L48 344Z" stroke={colors.white} strokeOpacity={0.15} strokeWidth={2} strokeDasharray="3 9" strokeLinecap="round" />
        {posts.map(({ at, bend }) => <Path key={at[0]} d={`M${at.join(" ")}Q${bend.join(" ")} ${hub.join(" ")}`} stroke={colors.white} strokeOpacity={0.3} strokeWidth={2} />)}
        {posts.map(({ at, r }) => <Circle key={at[0]} cx={at[0]} cy={at[1]} r={r} fill={colors.brandDeep} stroke={colors.white} strokeWidth={2.5} />)}
      </Svg>
      {moving && <Animated.View style={[styles.wave, { opacity: clock.interpolate({ inputRange: [0, 0.7, 1], outputRange: [0.6, 0, 0] }), transform: [{ scale: clock.interpolate({ inputRange: [0, 0.7, 1], outputRange: [1, 2.6, 2.6] }) }] }]} />}
      {moving && senders.map((index, order) => {
        const { at, bend } = posts[index];
        const start = 0.05 + order * 0.3;
        const inputRange = steps.map((step) => start + step * 0.3);
        const along = (axis: 0 | 1) => clock.interpolate({ inputRange, outputRange: curve(at[axis], bend[axis], hub[axis]), extrapolate: "clamp" });
        const opacity = clock.interpolate({ inputRange: [start, start + 0.04, start + 0.24, start + 0.3], outputRange: [0, 1, 1, 0], extrapolate: "clamp" });
        return <Animated.View key={index} style={[styles.signal, { opacity, transform: [{ translateX: along(0) }, { translateY: along(1) }] }]} />;
      })}
      <View style={styles.hub}>
        <Svg width={hubSize} height={hubSize} viewBox="-4 -4 40 40" fill="none">
          <Path d="M21 11.500c-1-1.800-2.800-2.700-5-2.700-2.900 0-5 1.400-5 3.600 0 4.900 10 2.400 10 7.200 0 2.200-2.100 3.600-5 3.600-2.300 0-4.200-.9-5.200-2.800" stroke={colors.brand} strokeWidth={2.8} strokeLinecap="round" />
        </Svg>
      </View>
    </View>
  );
}

const centered = { position: "absolute", left: hub[0] * scale - hubSize / 2, top: hub[1] * scale - hubSize / 2, width: hubSize, height: hubSize, borderRadius: hubSize / 2 } as const;
const styles = StyleSheet.create({
  network: { position: "absolute", top: -104, right: -96, width, height, opacity: 0.7 },
  wave: { ...centered, borderWidth: 1, borderColor: colors.white },
  signal: { position: "absolute", left: 0, top: 0, width: dot, height: dot, borderRadius: dot / 2, backgroundColor: colors.signal },
  hub: { ...centered, backgroundColor: colors.white },
});
