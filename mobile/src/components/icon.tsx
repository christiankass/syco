import type { ReactNode } from "react";
import Svg, { Circle, Path, Rect } from "react-native-svg";

const paths = {
  audio: <><Path d="M9 18V5l10-2v13" /><Circle cx="6.5" cy="18" r="2.5" /><Circle cx="16.5" cy="16" r="2.5" /></>,
  image: <><Rect x="3" y="4" width="18" height="16" rx="2" /><Circle cx="8.5" cy="9.5" r="1.5" /><Path d="M21 16l-5-5-9 9" /></>,
  attach: <Path d="M20 11.500l-8.300 8.300a5.300 5.300 0 0 1-7.500-7.500l8.600-8.600a3.500 3.500 0 0 1 5 5l-8.500 8.500a1.800 1.800 0 0 1-2.500-2.500l7.800-7.800" />,
  back: <Path d="M15 5l-7 7 7 7" />,
  bell: <Path d="M6 16V11a6 6 0 0 1 12 0v5l2 2H4zM10 21h4" />,
  chat: <Path d="M4 5h16v11H11l-5 4v-4H4z" />,
  check: <Path d="M4 12.500l5 5L20 6.500" />,
  clock: <><Circle cx="12" cy="12" r="9" /><Path d="M12 7v5l3 2" /></>,
  cross: <Path d="M6 6l12 12M18 6L6 18" />,
  edit: <Path d="M4 20l1-5L16 4l4 4L9 19z" />,
  home: <Path d="M4 11l8-7 8 7v9H4zM10 20v-6h4v6" />,
  lock: <><Rect x="5" y="11" width="14" height="9" rx="2" /><Path d="M8 11V8a4 4 0 0 1 8 0v3" /></>,
  offline: <Path d="M3 3l18 18M8.500 16.500a5 5 0 0 1 7 0M5 13a10 10 0 0 1 4-2.400M2 9a15 15 0 0 1 4-2.500M11 5a15 15 0 0 1 11 4M15 10.800A10 10 0 0 1 19 13M12 20h.01" />,
  phone: <><Rect x="6" y="2" width="12" height="20" rx="2" /><Path d="M11 18h2" /></>,
  reply: <Path d="M10 6l-6 6 6 6M4 12h10c4 0 6 2 6 6" />,
  report: <Path d="M6 3h9l4 4v14H6zM9 11h7M9 15h7" />,
  right: <Path d="M9 5l7 7-7 7" />,
  search: <><Circle cx="11" cy="11" r="6.5" /><Path d="M16 16l5 5" /></>,
  send: <Path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  upload: <Path d="M7 18a5 5 0 0 1 0-10 6 6 0 0 1 11.500 2A4 4 0 0 1 18 18M12 20v-8M9 14.500l3-3 3 3" />,
  user: <><Circle cx="12" cy="8" r="4" /><Path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  users: <><Circle cx="9" cy="8" r="3.5" /><Path d="M2 20c.8-3.600 3.400-5.500 7-5.500s6.200 1.900 7 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.800c2 .9 3.100 2.600 3.500 5.200" /></>,
  warning: <Path d="M12 3l10 18H2zM12 10v5M12 18h.01" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

/** Toujours décorative : le texte voisin porte le sens. */
export function Icon({ name, size = 22, color }: { name: IconName; size?: number; color: string }) {
  return (
    <Svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke={color} strokeWidth={1.8} strokeLinecap="round" strokeLinejoin="round" accessibilityElementsHidden importantForAccessibility="no-hide-descendants">
      {paths[name]}
    </Svg>
  );
}
