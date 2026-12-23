import type { ReactNode } from "react";

const paths = {
  back: <path d="M15 5l-7 7 7 7" />,
  check: <path d="M4 12.500l5 5L20 6.500" />,
  clock: <><circle cx="12" cy="12" r="9" /><path d="M12 7v5l3 2" /></>,
  cross: <path d="M6 6l12 12M18 6L6 18" />,
  attach: <path d="M20 11.500l-8.300 8.300a5.300 5.300 0 0 1-7.500-7.500l8.600-8.600a3.500 3.500 0 0 1 5 5l-8.500 8.500a1.800 1.800 0 0 1-2.500-2.500l7.800-7.800" />,
  bell: <path d="M6 10a6 6 0 0 1 12 0c0 4 1 6 2 7H4c1-1 2-3 2-7M10 20a2 2 0 0 0 4 0" />,
  bell_off: <path d="M6 10a6 6 0 0 1 9.500-4.900M18 10c0 4 1 6 2 7H8M10 20a2 2 0 0 0 4 0M3 3l18 18" />,
  chat: <path d="M4 5h16v11H11l-5 4v-4H4z" />,
  reply: <path d="M10 6l-6 6 6 6M4 12h10c4 0 6 2 6 6" />,
  search: <><circle cx="11" cy="11" r="6.500" /><path d="M16 16l5 5" /></>,
  send: <path d="M21 3L10 14M21 3l-7 18-4-7-7-4z" />,
  chart: <path d="M4 20h16M7 20v-7M12 20V5M17 20v-10" />,
  home: <><rect x="3" y="3" width="8" height="10" rx="1" /><rect x="13" y="3" width="8" height="6" rx="1" /><rect x="3" y="16" width="8" height="5" rx="1" /><rect x="13" y="12" width="8" height="9" rx="1" /></>,
  archive: <path d="M3 4h18v5H3zM5 9v11h14V9M10 13h4" />,
  download: <path d="M12 4v11M7 10.500l5 5 5-5M4 20h16" />,
  print: <path d="M7 8V3h10v5M7 17H4V8h16v9h-3M7 14h10v7H7z" />,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  audio: <><path d="M9 18V5l10-2v13" /><circle cx="6.500" cy="18" r="2.500" /><circle cx="16.500" cy="16" r="2.500" /></>,
  image: <><rect x="3" y="4" width="18" height="16" rx="2" /><circle cx="8.500" cy="9.500" r="1.500" /><path d="M21 16l-5-5-9 9" /></>,
  organization: <path d="M4 21V4a1 1 0 0 1 1-1h9a1 1 0 0 1 1 1v17M15 9h4a1 1 0 0 1 1 1v11M2 21h20M8 7h3M8 11h3M8 15h3" />,
  plus: <path d="M12 5v14M5 12h14" />,
  edit: <path d="M4 20l1-5L16 4l4 4L9 19z" />,
  review: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 14l2.500 2.500L16 11" /></>,
  report: <><path d="M6 3h9l4 4v14H6z" /><path d="M9 11h7M9 15h7" /></>,
  settings: <><path d="M4 7h9M19 7h1M4 17h1M11 17h9" /><circle cx="16" cy="7" r="3" /><circle cx="8" cy="17" r="3" /></>,
  shield: <path d="M12 3l7 3v5c0 5-3 8.500-7 10-4-1.500-7-5-7-10V6zM9 12l2 2 4-4" />,
  structure: <><rect x="9" y="3" width="6" height="5" rx="1" /><rect x="2" y="16" width="6" height="5" rx="1" /><rect x="16" y="16" width="6" height="5" rx="1" /><path d="M12 8v4M5 16v-4h14v4" /></>,
  user: <><circle cx="12" cy="8" r="4" /><path d="M4 21c1-4 4-6 8-6s7 2 8 6" /></>,
  users: <><circle cx="9" cy="8" r="3.500" /><path d="M2 20c.8-3.600 3.400-5.500 7-5.500s6.200 1.900 7 5.500M16 4.800a3.500 3.500 0 0 1 0 6.400M18.500 14.800c2 .9 3.100 2.600 3.500 5.200" /></>,
  warning: <path d="M12 3l10 18H2zM12 10v5M12 18h.01" />,
} satisfies Record<string, ReactNode>;

export type IconName = keyof typeof paths;

export function Icon({ name, size = 20 }: { name: IconName; size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" className="flex-none">
      {paths[name]}
    </svg>
  );
}
