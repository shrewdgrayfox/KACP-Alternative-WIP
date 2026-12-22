import { HashRouter, createHashRouter, RouterProvider, Routes, Route, Link, useLocation, useNavigate } from 'react-router-dom';
import { AuthProvider, useAuth, signIn, signOut } from './lib/AuthContext';
import { useEffect, useRef, useState } from 'react';
import { supabase } from './lib/supabase';
import ProfileAvatar from './components/ProfileAvatar';
import Home from './pages/Home';
import Editor from './pages/Editor';
import EditorJS from './pages/EditorJS';
import AuthPage from './pages/AuthPage';
import EditorShader from './pages/EditorShader';
import Subscriptions from './pages/Subscriptions';
import Project from './pages/Project';
import Profile from './pages/profile/main';
import EditProfile from './pages/EditProfile';
import Notifications from './pages/Notifications';
import ModCenter from './pages/ModCenter'
import DarkModeBtn from './components/DarkModeButton';
import HamburgerMenu from './components/HamburgerMenu';

export function useProfileStatus(userId) {
    const [profileStatus, setProfileStatus] = useState(null);
    const { profileRevision } = useAuth();

    useEffect(() => {
        let active = true;
        if (!userId) return () => { active = false; };

        supabase.from('profiles')
            .select('id,username,bio,avatar_url,standing,project_moderators(role)')
            .eq('id', userId)
            .maybeSingle()
            .then(({ data, error }) => {
                if (active) {
                    setProfileStatus({
                        userId: data?.id ?? userId,
                        username: data?.username ?? '',
                        bio: data?.bio ?? '',
                        avatarUrl: data?.avatar_url ?? '',
                        avatar_url: data?.avatar_url ?? '',
                        standing: data?.standing ?? null,
                        project_moderators: data?.project_moderators ?? [],
                        error: error?.message ?? ''
                    });
                }
            })
            .catch(error => {
                if (active) {
                    setProfileStatus({
                        userId,
                        username: '',
                        bio: '',
                        avatarUrl: '',
                        avatar_url: '',
                        standing: null,
                        project_moderators: [],
                        error: error instanceof Error ? error.message : String(error)
                    });
                }
            });

        return () => { active = false; };
    }, [userId, profileRevision]);

    return profileStatus?.userId === userId ? profileStatus : null;
}


function Nav() {
  const { session } = useAuth();
  const nav = useNavigate();
  const userId = session?.user.id;
  const location = useLocation();
  const [newMenuOpen, setNewMenuOpen] = useState(false);
  const [isModerator, setIsModerator] = useState(false);
  const accountMenuRef = useRef(null);
  const notificationBackground = location.pathname === '/notifications'
    ? location.state?.backgroundLocation ??
      { ...location, pathname: '/', search: '', hash: '', state: null }
    : location;
  const profileStatus = useProfileStatus(userId);
  const communityUsername = profileStatus?.username
    ? `${profileStatus.username[0].toUpperCase()}${profileStatus.username.slice(1)}`
    : 'Account';
  const [unreadStatus, setUnreadStatus] = useState({ userId: null, count: 0, error: '' });
  const unreadCount = unreadStatus.userId === userId ? unreadStatus.count : 0;
  const notificationError = unreadStatus.userId === userId ? unreadStatus.error : '';
  const [mobileMenuOpen, setMobileMenuOpen] = useState(false);

  useEffect(() => {
    let active = true;
    if (!userId) return () => { active = false; };

    supabase.rpc('is_project_moderator')
      .then(({ data, error: queryError }) => {
        if (!active) return;
        setIsModerator(data === true);
      })
      .catch(checkError => {
        if (active) {
          setIsModerator(false);
        }
      });


    function loadUnreadCount() {
      supabase.from('project_notifications')
        .select('id', { count: 'exact', head: true })
        .eq('recipient_id', userId)
        .is('read_at', null)
        .then(({ count, error }) => {
          if (!active) return;
          setUnreadStatus({ userId, count: count ?? 0, error: error?.message ?? '' });
        })
        .catch(error => {
          if (active) {
            setUnreadStatus({
              userId,
              count: 0,
              error: error instanceof Error ? error.message : String(error),
            });
          }
        });
    }

    loadUnreadCount();
    const intervalId = window.setInterval(loadUnreadCount, 30000);

    return () => {
      active = false;
      window.clearInterval(intervalId);
    };
  }, [userId, location.key]);

  useEffect(() => {
    if (!newMenuOpen) return undefined;

    function closeOnEscape(event) {
      if (event.key === 'Escape') setNewMenuOpen(false);
    }

    window.addEventListener('keydown', closeOnEscape);
    return () => window.removeEventListener('keydown', closeOnEscape);
  }, [newMenuOpen]);

  useEffect(() => {
    function closeAccountMenu(event) {
      const menu = accountMenuRef.current;
      if (!menu?.open) return;

      if (event.type === 'keydown' && event.key === 'Escape') {
        menu.open = false;
        menu.querySelector('summary')?.focus();
      } else if (event.type === 'pointerdown' && !menu.contains(event.target)) {
        menu.open = false;
      }
    }

    document.addEventListener('pointerdown', closeAccountMenu);
    document.addEventListener('keydown', closeAccountMenu);
    return () => {
      document.removeEventListener('pointerdown', closeAccountMenu);
      document.removeEventListener('keydown', closeAccountMenu);
    };
  }, []);

  return (
    <>
      <header className="site-header">
        <Link className="brand" to="/">CloverCode</Link>
        <nav id="primary-nav"
          className={`site-nav${mobileMenuOpen ? ' is-open' : ''}`}
          aria-label="Main navigation">
          
          {isModerator && <Link to='/mod-center'>Mod Center</Link>}
          <Link to="/">Browse</Link>
          {session && (
            <button
              className="nav-create"
              type="button"
              aria-haspopup="dialog"
              aria-expanded={newMenuOpen}
              onClick={() => setNewMenuOpen(true)}
            >
              New
            </button>
          )}

          {session && <details className="nav-account" ref={accountMenuRef}>
                <summary
                  aria-label="Account menu"
                  title={profileStatus?.error || undefined}
                >
                  <ProfileAvatar
                    avatarUrl={profileStatus?.avatarUrl}
                    size="small"
                  />
                  <span className="nav-account-name">{communityUsername}</span>
                  {userId && unreadCount > 0 && <span className="nav-unread-dot" aria-hidden="true" />}
                  <svg className="nav-account-chevron" aria-hidden="true" viewBox="0 0 16 16"><path d="m3 6 5 5 5-5" /></svg>
                </summary>
                <div className="nav-account-menu">
                  <Link
                    aria-label={notificationError
                      ? `Notifications (unread count unavailable: ${notificationError})`
                      : `Notifications${unreadCount ? `, ${unreadCount} unread` : ''}`}
                    className="nav-account-notifications"
                    to="/notifications"
                    state={{ backgroundLocation: notificationBackground }}
                    onClick={event => { event.currentTarget.closest('details').open = false; }}
                  >
                    <svg className="nav-account-menu-icon" aria-hidden="true" viewBox="0 0 20 20">
                      <path d="M15.5 8a5.5 5.5 0 0 0-11 0c0 6-2 6-2 7.5h15C17.5 14 15.5 14 15.5 8ZM8 18h4" />
                    </svg>
                    <span className="nav-account-link-copy">
                      <strong>Notifications</strong>
                      <small>{notificationError
                        ? 'Unread count unavailable'
                        : unreadCount
                          ? `${unreadCount} unread notification${unreadCount === 1 ? '' : 's'}`
                          : 'No new notifications'}</small>
                    </span>
                    {notificationError && <span className="notification-count" title={notificationError}>!</span>}
                    {userId && unreadCount > 0 && <span className="notification-count">{unreadCount}</span>}
                    <svg className="nav-account-menu-chevron" aria-hidden="true" viewBox="0 0 16 16"><path d="m5 3 5 5-5 5" /></svg>
                  </Link>
                  <Link
                    className="nav-account-menu-item"
                    to={`/profile/${session.user.id}`}
                    onClick={event => { event.currentTarget.closest('details').open = false; }}
                  >
                    <svg className="nav-account-menu-icon" aria-hidden="true" viewBox="0 0 20 20">
                      <circle cx="10" cy="6.5" r="3.2" />
                      <path d="M3.5 17a6.5 6.5 0 0 1 13 0" />
                    </svg>
                    <span>Profile</span>
                  </Link>
                  <Link
                    className="nav-account-menu-item"
                    to="/profile/edit"
                    onClick={event => { event.currentTarget.closest('details').open = false; }}
                  >
                    <svg className="nav-account-menu-icon" aria-hidden="true" viewBox="0 0 20 20">
                      <path d="M8.2 2.5h3.6l.5 2a6 6 0 0 1 1.3.8l1.9-.7 1.8 3.1-1.5 1.4a6 6 0 0 1 0 1.7l1.5 1.4-1.8 3.1-1.9-.7a6 6 0 0 1-1.3.8l-.5 2H8.2l-.5-2a6 6 0 0 1-1.3-.8l-1.9.7-1.8-3.1 1.5-1.4a6 6 0 0 1 0-1.7L2.7 7.7l1.8-3.1 1.9.7a6 6 0 0 1 1.3-.8l.5-2Z" />
                      <circle cx="10" cy="10" r="2.1" />
                    </svg>
                    <span>Settings</span>
                  </Link>
                  <div className="nav-account-menu-divider" />
                  <button
                    className="nav-account-menu-item nav-account-signout"
                    type="button"
                    onClick={event => {
                      event.currentTarget.closest('details').open = false;
                      signOut();
                    }}
                  >
                    <svg className="nav-account-menu-icon" aria-hidden="true" viewBox="0 0 20 20">
                      <path d="M8 3H4.5A1.5 1.5 0 0 0 3 4.5v11A1.5 1.5 0 0 0 4.5 17H8M11 6l4 4-4 4m4-4H7" />
                    </svg>
                    <span>Sign out</span>
                  </button>
                </div>
              </details>
          }
          { !session && <Link to="/login">Login</Link>}
          <DarkModeBtn />
        </nav>
        <HamburgerMenu
          isOpen={mobileMenuOpen}
          onClick={() => setMobileMenuOpen(open => !open)}
        />
      </header>

      {newMenuOpen && (
        <div
          className="new-project-backdrop"
          role="presentation"
          onMouseDown={event => {
            if (event.target === event.currentTarget) setNewMenuOpen(false);
          }}
        >
          <section
            className="new-project-modal"
            role="dialog"
            aria-modal="true"
            aria-labelledby="new-project-title"
          >
            <div className="new-project-heading">
              <h2 id="new-project-title">Create a new project</h2>
              <button
                className="discrete-btn new-project-close"
                type="button"
                aria-label="Close"
                onClick={() => setNewMenuOpen(false)}
              >
                <svg aria-hidden="true" viewBox="0 0 24 24">
                  <path d="M6 6l12 12M18 6L6 18" />
                </svg>
              </button>
            </div>
            <p>Choose a language to start with.</p>
            <div className="new-project-options">
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  nav('/new/html');
                }}
              >
                <strong>HTML</strong>
                <span>HTML, CSS, and JavaScript</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  nav('/new/js');
                }}
              >
                <strong>JavaScript</strong>
                <span>p5.js canvas</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  nav('/new/pjs');
                }}
              >
                <strong>Khan Processing</strong>
                <span>KA-compatible Processing.js</span>
              </button>
              <button
                type="button"
                onClick={() => {
                  setNewMenuOpen(false);
                  nav('/new/shader');
                }}
              >
                <strong>Shadercode</strong>
                <span>GLSL ES 3 multipass shader workspace</span>
              </button>
            </div>
          </section>
        </div>
      )}
    </>
  );
}

function Footer() {
  return (
    <footer className="site-footer">
      <div id="footer-flexbox">
        <p className="footer-brand">
          <strong>CloverCode</strong>
          <span>Open-source community coding platform</span>
        </p>
        <nav className="footer-links" aria-label="Footer">
          <a
            href="https://opensource.org/license/mit"
            target="_blank"
            rel="noopener noreferrer"
            className="footer-link"
          >
            MIT License
          </a>
          <a
            href="https://github.com/Arrow-programming/KACP-Alternative-WIP"
            target="_blank"
            rel="noopener noreferrer"
            className="footer-link"
          >
            GitHub
          </a>
        </nav>
        <p className="footer-disclaimer">
          Independent community project. Not affiliated with or endorsed by Khan Academy.
        </p>
      </div>
    </footer>
  );
}

function AppContent() {
  const location = useLocation();
  const isNotificationsOpen = location.pathname === '/notifications';
  const backgroundLocation = location.state?.backgroundLocation ??
    (isNotificationsOpen
      ? { ...location, pathname: '/', search: '', hash: '', state: null }
      : null);

  return (
    <>
      <Nav />
      <div className="page-content">
        <Routes location={backgroundLocation || location}>
          <Route path="/" element={<Home />} />
          <Route path="/new/html" element={<Editor />} />
          <Route path="/login" element={<AuthPage />} />
          <Route path="/register" element={<AuthPage />} />
          <Route path="/new/js" element={<EditorJS key="p5" />} />
          <Route path="/new/pjs" element={<EditorJS key="pjs" renderer="pjs" />} />
          <Route path="/new/shader" element={<EditorShader/>} />
          <Route path="/project/:id" element={<Project />} />
          <Route path="/profile/edit" element={<EditProfile />} />
          <Route path="/profile/:id" element={<Profile />} />
          <Route path="/subscriptions/:id" element={<Subscriptions />} />
          <Route path="/mod-center" element={<ModCenter />} />
        </Routes>
      </div>
      {isNotificationsOpen && (
        <Routes location={location}>
          <Route path="/notifications" element={<Notifications />} />
        </Routes>
      )}
      <Footer />
    </>
  );
}

const router = createHashRouter([{ path: '*', element: <AppContent /> }]);

export default function App() {
  return (
    <AuthProvider>
      <RouterProvider router={router} />
    </AuthProvider>
  );
}