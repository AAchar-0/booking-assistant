// The shell: top bar, the current page (chosen from the #hash in the address bar), the bottom block on phones, and the footer.
// A hash router (#/book) is used on purpose: GitHub Pages serves static files only, so a path like /book would give a 404 on refresh.
import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { api } from './api.js';
import { useAuth } from './auth.jsx';
import { parseHash, splitBrand } from './format.js';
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
import { BookingListPage, BookingPage } from './pages/CalendarPage.jsx';
import ServicePage from './pages/ServicePage.jsx';

const PORTFOLIO_URL = import.meta.env.VITE_PORTFOLIO_URL || 'https://aachar-0.github.io/';
const SOURCE_URL = import.meta.env.VITE_SOURCE_URL || 'https://github.com/AAchar-0/booking-assistant';
const THEME_KEY = 'booking.theme';

function useHashRoute() {
  const [route, setRoute] = useState(() => parseHash(window.location.hash));
  useEffect(() => {
    const onChange = () => {
      const next = parseHash(window.location.hash);
      setRoute((old) => { if (old.path !== next.path) window.scrollTo(0, 0); return next; });   // typing in the search box changes the address but must not jump the page
    };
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
  const [unread, setUnread] = useState(0);
  const menuRef = useRef(null);
  // On phones the bottom block is fixed; its height is measured so the page never hides behind it.
  useEffect(() => {
    const dock = document.querySelector('.page-end');
    if (!dock) return undefined;
    const set = () => document.documentElement.style.setProperty('--dock', wide ? '0px' : `${dock.offsetHeight}px`);
    set();
    const watcher = new ResizeObserver(set);
    watcher.observe(dock);
    return () => watcher.disconnect();
  }, [wide, config]);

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

  useEffect(() => { setMenu(false); }, [route.path]);
  useEffect(() => {
    if (!menu) return undefined;
    const away = (e) => { if (menuRef.current && !menuRef.current.contains(e.target)) setMenu(false); };
    const key = (e) => { if (e.key === 'Escape') setMenu(false); };
    document.addEventListener('pointerdown', away); document.addEventListener('keydown', key);
    return () => { document.removeEventListener('pointerdown', away); document.removeEventListener('keydown', key); };
  }, [menu]);

  // Signed in (just now, or remembered from before) while on the login page: go straight on, to the page asked for or the services.
  useEffect(() => {
    if (ready && user && route.path === '/login') {
      const next = route.params.next;
      window.location.replace(`#${next && next.startsWith('/') && !next.startsWith('//') ? next : '/'}`);
    }
  }, [ready, user, route.path, route.params.next]);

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
      case '/list': page = <BookingListPage params={route.params} />; break;
      case '/booking': page = <BookingPage params={route.params} />; break;
      case '/service': page = <ServicePage params={route.params} />; break;
      case '/book': page = <BookPage params={route.params} onBooked={bumped} />; break;
      case '/mine': page = <MyBookingsPage version={bookingsVersion} />; break;
      case '/calendar': page = <CalendarPage version={bookingsVersion} />; break;
      case '/categories': page = <CategoriesPage />; break;
      case '/chat': page = <ChatPage params={route.params} />; break;
      case '/notifications': page = <NotificationsPage onChange={checkNotes} />; break;
      case '/profile': page = <ProfilePage />; break;
      case '/assistant': page = <AssistantPage onBooked={bumped} />; break;
      case '/login': page = <AuthPage next={route.params.next} />; break;
      case '/admin': page = <AdminPage params={route.params} />; break;
      default: page = <ServicesPage params={route.params} />;
    }
  }

  // Items shown in the dropdown (phones) and in the icon row (wide screens).
  const items = [
    { id: 'services', icon: 'list', label: 'Services', run: () => goTo('/') , open: true },
    { id: 'categories', icon: 'grid', label: 'Categories', run: () => goTo('/categories'), open: true },
    ...(isStaff ? [] : [{ id: 'mine', icon: 'book', label: 'My bookings', short: 'Bookings', run: () => goTo('/mine') }]),
    { id: 'calendar', icon: 'calendar', label: isStaff ? 'Schedule' : 'Calendar', run: () => goTo('/calendar') },
    { id: 'chat', icon: 'chat', label: isStaff ? 'Customer chats' : 'Chat', run: () => goTo('/chat') },
    ...(isStaff ? [{ id: 'admin', icon: 'shield', label: 'Admin', run: () => goTo('/admin') }] : []),
    user ? { id: 'out', icon: 'logout', label: 'Log out', run: doLogout } : { id: 'in', icon: 'login', label: 'Log in', run: () => goTo('/login') },
  ];
  const aiOn = true;       // the button is always there; the page itself says when the assistant is not switched on
  const bell = (
    <button type="button" className="icon-button bell" aria-label={unread ? `Notifications, ${unread} new` : 'Notifications'} onClick={() => goTo('/notifications')}>
      <Icon name="bell" size={24} />{unread > 0 && <span className="badge-count">{unread > 99 ? '99+' : unread}</span>}
    </button>
  );
  const [brandFirst, brandRest] = splitBrand(config?.businessName);
  const brandA = brandFirst.toUpperCase();
  const brandB = route.path === '/admin' ? 'Admin' : brandRest;

  // Wide screens: a side bar on the left, in the usual order, with Log out last.
  const sideItems = [
    { id: 'services', icon: 'list', label: 'Services', path: '/', also: ['/book', '/service'] },
    { id: 'categories', icon: 'grid', label: 'Categories', path: '/categories' },
    ...(isStaff ? [] : [{ id: 'mine', icon: 'book', label: 'My bookings', path: '/mine' }]),
    { id: 'calendar', icon: 'calendar', label: isStaff ? 'Schedule' : 'Calendar', path: '/calendar', also: ['/list', '/booking'] },
    { id: 'chat', icon: 'chat', label: isStaff ? 'Customer chats' : 'Chat', path: '/chat' },
    { id: 'notifications', icon: 'bell', label: 'Notifications', path: '/notifications', count: unread },
    { id: 'ai', icon: 'bot', label: 'Ask AI', path: '/assistant' },
    { id: 'profile', icon: 'user', label: 'Profile', path: '/profile' },
    ...(isStaff ? [{ id: 'admin', icon: 'shield', label: 'Admin', path: '/admin' }] : []),
  ];
  const isHere = (i) => route.path === i.path || (i.also ?? []).includes(route.path);

  return (
    <ConfigContext.Provider value={value}>
      <a className="skip-link" href="#main">Skip to content</a>
      <header className="site-header">
        <a className="brand" href="#/" aria-label={`${config?.businessName ?? 'Acacia Studio'}, home`}>
          <span className="brand-box">{brandA}</span>{brandB && <span className="brand-rest">{brandB}</span>}
        </a>
        {wide ? (
          <div className="top-right">
            {bell}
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
      <div className={wide ? 'layout' : 'layout single'}>
      {wide && (
        <aside className="sidebar" aria-label="Main">
          <div className="side-search-wrap"><SearchBox direction="down" className="side-search" /></div>
          <ul>
            {sideItems.map((i) => (
              <li key={i.id}>
                <button type="button" className={`side-item${isHere(i) ? ' current' : ''}`} aria-current={isHere(i) ? 'page' : undefined} onClick={() => goTo(i.path)}>
                  <Icon name={i.icon} size={20} /><span>{i.label}</span>
                  {i.count > 0 && <span className="badge-count static">{i.count}</span>}
                </button>
              </li>
            ))}
          </ul>
          <button type="button" className="side-item logout" onClick={user ? doLogout : () => goTo('/login')}>
            <Icon name={user ? 'logout' : 'login'} size={20} /><span>{user ? 'Log out' : 'Log in'}</span>
          </button>
        </aside>
      )}
      <div className="content">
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
          <p>&copy; {new Date().getFullYear()} Anade Acharo.{' '}
            <a href={PORTFOLIO_URL} rel="noopener">Portfolio</a> &middot; <a href={SOURCE_URL} rel="noopener">Source code</a></p>
        </footer>
      </div>
      </div>
      </div>
      <ScrollThumb />
    </ConfigContext.Provider>
  );
}
