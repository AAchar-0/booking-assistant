// The shell: top bar, the current page (chosen from the #hash in the address bar), the bottom block on phones, and the footer.
// A hash router (#/book) is used on purpose: GitHub Pages serves static files only, so a path like /book would give a 404 on refresh.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useAuth } from './auth.jsx';
import { parseHash, splitBrand } from './format.js';
import { iconColumns } from './layout.js';
import { ConfigContext, go } from './context.js';
import Icon from './icons.jsx';
import SearchBox from './components/SearchBox.jsx';
import ScrollThumb from './components/ScrollThumb.jsx';
import ServicesPage from './pages/ServicesPage.jsx';
import CategoriesPage from './pages/CategoriesPage.jsx';
import BookPage from './pages/BookPage.jsx';
import MyBookingsPage from './pages/MyBookingsPage.jsx';
import CalendarPage from './pages/CalendarPage.jsx';
import ChatPage from './pages/ChatPage.jsx';
import NotificationsPage from './pages/NotificationsPage.jsx';
import ProfilePage from './pages/ProfilePage.jsx';
import AuthPage from './pages/AuthPage.jsx';
import AdminPage from './pages/AdminPage.jsx';
import AssistantPage from './pages/AssistantPage.jsx';

const PORTFOLIO_URL = import.meta.env.VITE_PORTFOLIO_URL || 'https://aachar-0.github.io/';
const SOURCE_URL = import.meta.env.VITE_SOURCE_URL || 'https://github.com/AAchar-0/booking-assistant';
const THEME_KEY = 'booking.theme';

function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => { setRoute(parseHash(window.location.hash)); window.scrollTo(0, 0); };
    window.addEventListener('hashchange', onChange);
    return () => window.removeEventListener('hashchange', onChange);
  }, []);
  return route;
}

function useWidth() {
  const [w, setW] = useState(window.innerWidth);
  useEffect(() => { const f = () => setW(window.innerWidth); window.addEventListener('resize', f); return () => window.removeEventListener('resize', f); }, []);
  return w;
}

function useTheme() {
  const [theme, setTheme] = useState(() => {
    try { const saved = localStorage.getItem(THEME_KEY); if (saved) return saved; } catch { /* private mode */ }
    return window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  });
  useEffect(() => {
    document.documentElement.dataset.theme = theme;
    try { localStorage.setItem(THEME_KEY, theme); } catch { /* private mode */ }
  }, [theme]);
  return [theme, () => setTheme(theme === 'dark' ? 'light' : 'dark')];
}

export default function App() {
  const route = useHashRoute();
  const width = useWidth();
  const wide = width >= 800;
  const { user, ready, logout } = useAuth();
  const [theme, toggleTheme] = useTheme();
  const [config, setConfig] = useState(null);
  const [serverState, setServerState] = useState('waking');   // 'waking' | 'up' | 'down'
  const [bookingsVersion, setBookingsVersion] = useState(0);
  const [menu, setMenu] = useState(false);
  const [searchOpen, setSearchOpen] = useState(false);
  const [unread, setUnread] = useState(0);
  const menuRef = useRef(null);

  useEffect(() => {
    let cancelled = false;
    api('/config').then((c) => { if (!cancelled) { setConfig(c); setServerState('up'); } })
      .catch(() => { if (!cancelled) setServerState('down'); });
    return () => { cancelled = true; };
  }, []);

  // The bell: check for new notifications every 12 seconds, and straight away after a booking or a message.
  const checkNotes = useCallback(() => {
    if (!user) { setUnread(0); return; }
    api('/notifications/unread').then((r) => setUnread(r.unread)).catch(() => {});
  }, [user]);
  useEffect(() => {
    checkNotes();
    if (!user) return undefined;
    const timer = setInterval(checkNotes, 12000);
    window.addEventListener('notes:refresh', checkNotes);
    window.addEventListener('hashchange', checkNotes);
    return () => { clearInterval(timer); window.removeEventListener('notes:refresh', checkNotes); window.removeEventListener('hashchange', checkNotes); };
  }, [user, checkNotes]);

  useEffect(() => { setMenu(false); setSearchOpen(false); }, [route.path]);
  useEffect(() => {
    if (!menu) return undefined;
    const away = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    const key = (e) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [menu]);

  const value = useMemo(() => config, [config]);
  const isStaff = user?.role === 'ADMIN' || user?.role === 'OWNER';
  const needLogin = (path) => (user ? path : `/login?next=${encodeURIComponent(path)}`);
  const goTo = (path) => { setMenu(false); window.location.hash = `#${needLogin(path)}`; };
  const doLogout = () => { logout(); setMenu(false); go('/'); };

  let page;
  if (!config) {
    page = serverState === 'down'
      ? <p className="notice notice-error" role="alert">The booking server is not answering. Please refresh in a minute.</p>
      : <p className="notice notice-info" role="status">Getting things ready. Free hosting can take up to a minute the first time...</p>;
  } else {
    const bumped = () => setBookingsVersion((n) => n + 1);
    switch (route.path) {
      case '/book': page = <BookPage params={route.params} onBooked={bumped} />; break;
      case '/mine': page = <MyBookingsPage version={bookingsVersion} />; break;
      case '/calendar': page = <CalendarPage version={bookingsVersion} />; break;
      case '/categories': page = <CategoriesPage />; break;
      case '/chat': page = <ChatPage params={route.params} />; break;
      case '/notifications': page = <NotificationsPage onChange={checkNotes} />; break;
      case '/profile': page = <ProfilePage />; break;
      case '/assistant': page = <AssistantPage onBooked={bumped} />; break;
      case '/login': page = <AuthPage next={route.params.next} />; break;
      case '/admin': page = <AdminPage />; break;
      default: page = <ServicesPage params={route.params} />;
    }
  }

  // Items shown in the dropdown (phones) and in the icon row (wide screens).
  const items = [
    { id: 'services', icon: 'list', label: 'Services', run: () => goTo('/') , open: true },
    { id: 'categories', icon: 'grid', label: 'Categories', run: () => goTo('/categories'), open: true },
    { id: 'mine', icon: 'book', label: 'My bookings', short: 'Bookings', run: () => goTo('/mine') },
    { id: 'calendar', icon: 'calendar', label: 'Calendar', run: () => goTo('/calendar') },
    { id: 'chat', icon: 'chat', label: 'Chat', run: () => goTo('/chat') },
    ...(isStaff ? [{ id: 'admin', icon: 'shield', label: 'Admin', run: () => goTo('/admin') }] : []),
    user ? { id: 'out', icon: 'logout', label: 'Log out', run: doLogout } : { id: 'in', icon: 'login', label: 'Log in', run: () => goTo('/login') },
  ];
  const aiOn = true;       // the button is always there; the page itself says when the assistant is not switched on
  const bell = (
    <button type="button" className="icon-button bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => goTo('/notifications')}>
      <Icon name="bell" size={24} />{unread > 0 && <span className="badge-count">{unread > 99 ? '99+' : unread}</span>}
    </button>
  );
  const [brandA, brandB] = splitBrand(config?.businessName);

  // Wide screens: every icon in a tidy grid, from the theme button leftwards, never past the middle of the screen.
  const wideItems = [
    { id: 'bell', node: bell, label: 'Alerts' },
    { id: 'search', icon: 'search', label: 'Search', run: () => setSearchOpen(!searchOpen) },
    ...(aiOn ? [{ id: 'ai', icon: 'bot', label: 'Ask AI', run: () => goTo('/assistant') }] : []),
    ...items.filter((i) => i.id !== 'out' && i.id !== 'in').map((i) => ({ ...i, label: i.short ?? i.label })),
    { id: 'profile', icon: 'user', label: 'Profile', run: () => goTo('/profile') },
    items[items.length - 1],
  ];
  const maxCols = Math.max(3, Math.floor((width / 2 - 70) / 62));
  const cols = iconColumns(wideItems.length, maxCols);
  const crowded = wideItems.length > cols && wideItems.length % cols !== 0;

  return (
    <ConfigContext.Provider value={value}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="brand" href="#/" aria-label={`${config?.businessName ?? 'Acacia Studio'}, home`}>
          <span className="brand-box">{brandA}</span>{brandB && <span className="brand-rest">{brandB}</span>}
        </a>
        {wide ? (
          <div className="top-right">
            <nav className="icon-grid" aria-label="Main" style={{ gridTemplateColumns: `repeat(${cols}, minmax(0, 1fr))`, width: `${cols * (crowded ? 56 : 64)}px` }}>
              {wideItems.map((i) => (i.node
                ? <div key={i.id} className="icon-cell">{i.node}<span>{i.label}</span></div>
                : <button key={i.id} type="button" className="icon-cell" onClick={i.run}><Icon name={i.icon} size={22} /><span>{i.label}</span></button>))}
            </nav>
            <button type="button" className="icon-button theme" aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'} onClick={toggleTheme}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={28} />
            </button>
          </div>
        ) : (
          <div className="top-right" ref={menuRef}>
            {bell}
            <button type="button" className="icon-button" aria-label="Menu" aria-expanded={menu} onClick={() => setMenu(!menu)}><Icon name={menu ? 'close' : 'menu'} size={26} /></button>
            <button type="button" className="icon-button theme" aria-label={theme === 'dark' ? 'Switch to the light theme' : 'Switch to the dark theme'} onClick={toggleTheme}>
              <Icon name={theme === 'dark' ? 'sun' : 'moon'} size={28} />
            </button>
            {menu && (
              <ul className="dropdown" role="menu">
                {items.map((i) => (
                  <li key={i.id} role="none"><button type="button" role="menuitem" onClick={i.run}><Icon name={i.icon} size={20} />{i.label}</button></li>
                ))}
              </ul>
            )}
          </div>
        )}
      </header>
      {wide && searchOpen && <div className="top-search"><SearchBox direction="down" autoFocus onDone={() => setSearchOpen(false)} /></div>}

      <main id="main">{page}</main>

      <div className="page-end">
        {!wide && (
          <div className="bottom-block">
            <div className="bottom-buttons">
              <button type="button" className="chip-button" onClick={() => go('/')}><Icon name="home" size={20} />Home</button>
              {aiOn && <button type="button" className="chip-button" onClick={() => goTo('/assistant')}><Icon name="bot" size={20} />Ask AI</button>}
              <button type="button" className="chip-button" onClick={() => goTo('/profile')}><Icon name="user" size={20} />Profile</button>
            </div>
            <SearchBox direction="up" className="mobile-search" />
          </div>
        )}
        <footer className="site-footer">
          <p>&copy; {new Date().getFullYear()} {config?.businessName ?? 'Acacia Studio'}. Created by Anade Acharo.{' '}
            <a href={PORTFOLIO_URL} rel="noopener">Portfolio</a> &middot; <a href={SOURCE_URL} rel="noopener">Source code</a></p>
        </footer>
      </div>
      <ScrollThumb />
    </ConfigContext.Provider>
  );
}
