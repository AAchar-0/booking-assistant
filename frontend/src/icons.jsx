// Small line icons drawn as SVG, so the app needs no icon font and no emoji. Every icon is decorative: the text next to it says what it is.
const PATHS = {
  home: <><path d="M4 11.5 12 5l8 6.5" /><path d="M6 10.5V19h4.5v-5h3v5H18v-8.5" /></>,
  bot: <><rect x="5" y="8" width="14" height="10" rx="3" /><path d="M12 4.5V8M9 12.5v1M15 12.5v1M3.5 12v3M20.5 12v3" /></>,
  user: <><circle cx="12" cy="8.5" r="3.5" /><path d="M5 19.5c.8-3.6 3.6-5.5 7-5.5s6.2 1.9 7 5.5" /></>,
  search: <><circle cx="11" cy="11" r="6" /><path d="m20 20-4.2-4.2" /></>,
  bell: <><path d="M6 17.5h12l-1.4-2.2V11a4.6 4.6 0 0 0-9.2 0v4.3Z" /><path d="M10 20h4" /></>,
  menu: <path d="M4 7h16M4 12h16M4 17h16" />,
  close: <path d="m6 6 12 12M18 6 6 18" />,
  calendar: <><rect x="4" y="5.5" width="16" height="14" rx="2" /><path d="M4 10h16M8.5 3.5v4M15.5 3.5v4" /></>,
  chat: <path d="M5 6h14a1.5 1.5 0 0 1 1.5 1.5v7A1.5 1.5 0 0 1 19 16h-7l-4.5 3.5V16H5a1.5 1.5 0 0 1-1.5-1.5v-7A1.5 1.5 0 0 1 5 6Z" />,
  grid: <><rect x="4" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="4" width="6.5" height="6.5" rx="1.2" /><rect x="4" y="13.5" width="6.5" height="6.5" rx="1.2" /><rect x="13.5" y="13.5" width="6.5" height="6.5" rx="1.2" /></>,
  list: <><path d="M9 7h11M9 12h11M9 17h11" /><circle cx="5" cy="7" r="1" /><circle cx="5" cy="12" r="1" /><circle cx="5" cy="17" r="1" /></>,
  shield: <path d="M12 4 5 7v5c0 4 2.7 6.7 7 8 4.3-1.3 7-4 7-8V7Z" />,
  logout: <><path d="M10 5H6.5A1.5 1.5 0 0 0 5 6.5v11A1.5 1.5 0 0 0 6.5 19H10" /><path d="M14 8.5 17.5 12 14 15.5M17.5 12H9.5" /></>,
  login: <><path d="M14 5h3.5A1.5 1.5 0 0 1 19 6.5v11a1.5 1.5 0 0 1-1.5 1.5H14" /><path d="M10 8.5 6.5 12l3.5 3.5M6.5 12h8" /></>,
  moon: <path d="M19.5 14.5A7.5 7.5 0 0 1 9.5 4.5a7.5 7.5 0 1 0 10 10Z" />,
  sun: <><circle cx="12" cy="12" r="4" /><path d="M12 3v2M12 19v2M3 12h2M19 12h2M5.6 5.6 7 7M17 17l1.4 1.4M5.6 18.4 7 17M17 7l1.4-1.4" /></>,
  eye: <><path d="M2.5 12S6 5.5 12 5.5 21.5 12 21.5 12 18 18.5 12 18.5 2.5 12 2.5 12Z" /><circle cx="12" cy="12" r="2.8" /></>,
  eyeOff: <><path d="M3 3l18 18" /><path d="M9.9 5.8A9 9 0 0 1 12 5.5c6 0 9.5 6.5 9.5 6.5a16 16 0 0 1-3.3 4M6.5 7.6A16 16 0 0 0 2.5 12S6 18.5 12 18.5a8.8 8.8 0 0 0 3.6-.8" /><path d="M9.9 9.9a2.8 2.8 0 0 0 4.2 3.6" /></>,
  left: <path d="m14.5 6-6 6 6 6" />,
  right: <path d="m9.5 6 6 6-6 6" />,
  down: <path d="m6 9.5 6 6 6-6" />,
  send: <path d="M4 12 20 4l-6 16-2.5-6.5Z" />,
  refresh: <><path d="M19 8a7.5 7.5 0 0 0-13-1.5L4.5 8" /><path d="M4.5 4v4H8.5" /><path d="M5 16a7.5 7.5 0 0 0 13 1.5L19.5 16" /><path d="M19.5 20v-4h-4" /></>,
  link: <><path d="M10 14a4 4 0 0 0 5.7 0l3-3a4 4 0 0 0-5.7-5.7l-1 1" /><path d="M14 10a4 4 0 0 0-5.7 0l-3 3A4 4 0 0 0 11 18.7l1-1" /></>,
  plus: <path d="M12 5v14M5 12h14" />,
  tag: <><path d="M4 12.5V5h7.5L20 13.5 13.5 20Z" /><circle cx="8.5" cy="9" r="1.2" /></>,
  scissors: <><circle cx="7" cy="7" r="2.5" /><circle cx="7" cy="17" r="2.5" /><path d="M9 8.5 20 17M9 15.5 20 7" /></>,
  heart: <path d="M12 19.5S4.5 15 4.5 9.8A3.8 3.8 0 0 1 12 8a3.8 3.8 0 0 1 7.5 1.8c0 5.200-7.500 9.700-7.500 9.700Z" />,
  sparkle: <path d="M12 4v5M12 15v5M4 12h5M15 12h5M7 7l2 2M15 15l2 2M17 7l-2 2M9 15l-2 2" />,
  camera: <><path d="M4.5 8h3l1.5-2.5h6L16.5 8h3v10.500h-15Z" /><circle cx="12" cy="13" r="3.2" /></>,
  book: <><path d="M5 5.5A1.500 1.500 0 0 1 6.500 4H19v13H6.500A1.500 1.500 0 0 0 5 18.500Z" /><path d="M5 18.500A1.500 1.500 0 0 0 6.500 20H19" /></>,
  music: <><path d="M9 17.500V6l10-2v11.500" /><circle cx="7" cy="17.500" r="2" /><circle cx="17" cy="15.500" r="2" /></>,
  leaf: <path d="M5 19c0-8 5-13 14-14 0 9-5 14-13 14ZM5 19l7-7" />,
  star: <path d="m12 4 2.400 5 5.500.7-4 3.800 1 5.500L12 16.400 7.100 19l1-5.500-4-3.800L9.600 9Z" />,
  tools: <><path d="M14.500 6.500a3.500 3.500 0 0 0 4 4.500L10 19.500a2 2 0 0 1-3-3L15 8" /><path d="M14.500 6.500 17 4l2.500 2.500" /></>,
  users: <><circle cx="9" cy="9" r="3" /><circle cx="17" cy="10" r="2.400" /><path d="M3.500 19c.6-3 2.800-4.700 5.500-4.700s4.900 1.700 5.500 4.700M15.500 14.500c2.300-.3 4.300.9 5 3.500" /></>,
  trash: <><path d="M5 7h14M9.500 7V5h5v2M7 7l.8 12h8.400L17 7" /></>,
  check: <path d="m5 12.500 4.500 4.500L19 7.500" />,
};

export default function Icon({ name, size = 22, className = '' }) {
  return (
    <svg className={`icon ${className}`} width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor"
      strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" focusable="false">
      {PATHS[name] ?? PATHS.tag}
    </svg>
  );
}
export const CATEGORY_ICONS = ['tag', 'scissors', 'heart', 'sparkle', 'camera', 'book', 'music', 'home', 'leaf', 'star', 'tools', 'users'];
