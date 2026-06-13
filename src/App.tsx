import { useState, useMemo, useEffect } from 'react';
import { LogOut, FileSpreadsheet, Search, Sun, Moon, Settings } from 'lucide-react';
import TokenManager from './common/TokenManager';
import LoginPage from './pages/LoginPage';
import BatchUpdatePage from './pages/BatchUpdatePage';
import EmployeeLookupPage from './pages/EmployeeLookupPage';
import AdminPage from './pages/AdminPage';

type PageRoute = 'batch' | 'lookup' | 'admin';

const PAGE_META: Record<PageRoute, { title: string; description: string; icon: typeof FileSpreadsheet }> = {
  batch: {
    title: 'Batch Paycode Upload',
    description: 'Upload spreadsheets and run concurrent paycode updates with live monitoring.',
    icon: FileSpreadsheet,
  },
  lookup: {
    title: 'Employee Registry Lookup',
    description: 'Audit individual employees, inspect timecards, and correct paycode assignments.',
    icon: Search,
  },
  admin: {
    title: 'Admin Settings',
    description: 'Manage tenant environments and configure system-wide defaults.',
    icon: Settings,
  },
};

export default function App() {
  const [session, setSession] = useState<{
    username: string;
    password: string;
    baseUrl: string;
  } | null>(null);

  const [currentPage, setCurrentPage] = useState<PageRoute>('batch');

  const [theme, setTheme] = useState<'dark' | 'light'>(() => {
    const saved = localStorage.getItem('operator-theme');
    return saved === 'light' ? 'light' : 'dark';
  });

  useEffect(() => {
    if (localStorage.getItem('operator-theme')) return;
    fetch('/api/config/settings')
      .then(res => res.ok ? res.json() : null)
      .then(data => {
        if (data?.defaultTheme === 'light' || data?.defaultTheme === 'dark') {
          setTheme(data.defaultTheme);
        }
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    document.body.classList.toggle('light-theme', theme === 'light');
    document.body.classList.toggle('dark-theme', theme === 'dark');
    localStorage.setItem('operator-theme', theme);
  }, [theme]);

  const tokenManager = useMemo(() => {
    if (!session) return null;
    return new TokenManager(
      session.baseUrl,
      () => ({ username: session.username, password: session.password }),
      (msg) => console.log(`[TokenManager] ${msg}`)
    );
  }, [session]);

  const handleLoginSuccess = (username: string, password: string, baseUrl: string) => {
    setSession({ username, password, baseUrl });
    setCurrentPage('batch');
  };

  const handleSignOut = () => {
    if (window.confirm('Are you sure you want to sign out? Active processes will stop.')) {
      setSession(null);
    }
  };

  const userInitials = session?.username
    ? session.username.slice(0, 2).toUpperCase()
    : '';

  if (!session || !tokenManager) {
    return (
      <LoginPage
        onLoginSuccess={handleLoginSuccess}
        theme={theme}
        onThemeChange={setTheme}
      />
    );
  }

  const PageIcon = PAGE_META[currentPage].icon;

  return (
    <div className="app-container">
      <header className="app-header">
        <nav className="app-navbar">
          <div className="navbar-inner">
            <div className="nav-brand">
              <div className="nav-logo">BF</div>
              <div className="nav-title">
                <h1>BeeForce Operator</h1>
                <p>Paycode Manager</p>
              </div>
            </div>

            <div className="nav-pill-group" role="tablist">
              {(Object.keys(PAGE_META) as PageRoute[]).map((route) => {
                const meta = PAGE_META[route];
                const Icon = meta.icon;
                return (
                  <button
                    key={route}
                    role="tab"
                    aria-selected={currentPage === route}
                    className={`nav-pill ${currentPage === route ? 'active' : ''}`}
                    onClick={() => setCurrentPage(route)}
                  >
                    <Icon size={15} />
                    <span className="nav-pill-label">{meta.title}</span>
                  </button>
                );
              })}
            </div>

            <div className="nav-actions">
              <button
                className="btn-icon"
                onClick={() => setTheme(prev => prev === 'dark' ? 'light' : 'dark')}
                title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
                aria-label="Toggle theme"
              >
                {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
              </button>

              <div className="user-chip">
                <span className="user-avatar">{userInitials}</span>
                <div className="user-info">
                  <span className="user-name">{session.username}</span>
                  <span className="user-status">
                    <span className="status-dot" /> Active session
                  </span>
                </div>
              </div>

              <button className="btn btn-ghost btn-signout" onClick={handleSignOut}>
                <LogOut size={15} />
                <span className="btn-signout-label">Sign Out</span>
              </button>
            </div>
          </div>
        </nav>
      </header>

      <main className="dashboard-content">
        <div className="page-header">
          <div className="page-header-icon">
            <PageIcon size={20} />
          </div>
          <div className="page-header-text">
            <h2>{PAGE_META[currentPage].title}</h2>
            <p>{PAGE_META[currentPage].description}</p>
          </div>
        </div>

        <div className="page-body" key={currentPage}>
          {currentPage === 'batch' ? (
            <BatchUpdatePage tokenManager={tokenManager} />
          ) : currentPage === 'lookup' ? (
            <EmployeeLookupPage tokenManager={tokenManager} />
          ) : (
            <AdminPage tokenManager={tokenManager} theme={theme} onThemeChange={setTheme} />
          )}
        </div>
      </main>

      <footer className="app-footer">
        <div className="footer-inner">
          <span className="footer-brand">BeeForce Operator Panel</span>
          <span className="footer-divider">·</span>
          <span>v1.0.0</span>
          <span className="footer-divider">·</span>
          <span>Licensed for Internal Corporate Operations</span>
        </div>
      </footer>
    </div>
  );
}
