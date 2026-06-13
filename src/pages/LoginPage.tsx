import React, { useState, useEffect } from 'react';
import { KeyRound, Globe, User, AlertTriangle, RefreshCw, Sun, Moon } from 'lucide-react';

interface LoginPageProps {
  onLoginSuccess: (username: string, password: string, baseUrl: string) => void;
  theme: 'dark' | 'light';
  onThemeChange: (theme: 'dark' | 'light') => void;
}

interface Tenant {
  id: string;
  name: string;
  baseUrl: string;
  basicAuth: string;
}

export default function LoginPage({ onLoginSuccess, theme, onThemeChange }: LoginPageProps) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [selectedTenantId, setSelectedTenantId] = useState('');
  const [baseUrl, setBaseUrl] = useState('');
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [isLoading, setIsLoading] = useState(false);
  const [isLoadingTenants, setIsLoadingTenants] = useState(true);
  const [errorMessage, setErrorMessage] = useState('');

  useEffect(() => {
    const fetchTenants = async () => {
      try {
        const response = await fetch('/api/config/tenants');
        if (!response.ok) throw new Error('Failed to load tenants');
        const data: Tenant[] = await response.json();
        setTenants(Array.isArray(data) ? data : []);
        if (data.length > 0) {
          setSelectedTenantId(data[0].id);
          setBaseUrl(data[0].baseUrl);
        }
      } catch {
        setTenants([]);
        setBaseUrl('https://saas-beeforce.labour.tech');
      } finally {
        setIsLoadingTenants(false);
      }
    };
    fetchTenants();
  }, []);

  const handleTenantChange = (tenantId: string) => {
    setSelectedTenantId(tenantId);
    const tenant = tenants.find(t => t.id === tenantId);
    if (tenant) setBaseUrl(tenant.baseUrl);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!username || !password) {
      setErrorMessage('Username and Password are required.');
      return;
    }
    if (!baseUrl) {
      setErrorMessage('Please select a tenant.');
      return;
    }

    setIsLoading(true);
    setErrorMessage('');

    try {
      const response = await fetch('/api/auth', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ username, password, baseUrl })
      });

      const data = await response.json();

      if (response.ok) {
        onLoginSuccess(username, password, baseUrl);
      } else {
        setErrorMessage(data.error || 'Authentication failed. Please verify credentials.');
      }
    } catch (error: unknown) {
      setErrorMessage(error instanceof Error ? error.message : 'Connection error. Check backend proxy server.');
    } finally {
      setIsLoading(false);
    }
  };

  return (
    <div className="login-container">
      <button
        className="btn-icon login-theme-toggle"
        onClick={() => onThemeChange(theme === 'dark' ? 'light' : 'dark')}
        title={theme === 'dark' ? 'Switch to Light Mode' : 'Switch to Dark Mode'}
        aria-label="Toggle theme"
      >
        {theme === 'dark' ? <Sun size={16} /> : <Moon size={16} />}
      </button>

      <div className="login-card">
        <div className="login-header">
          <div className="login-logo">BF</div>
          <h2>BeeForce Portal</h2>
          <p>Timecard & Paycode Batch Update Hub</p>
        </div>

        <form onSubmit={handleSubmit} className="login-form">
          <div className="form-group">
            <label className="form-label">Tenant Environment</label>
            <div className="input-wrapper">
              <Globe size={16} className="input-icon" />
              {isLoadingTenants ? (
                <select className="form-select form-select-with-icon" disabled>
                  <option>Loading tenants...</option>
                </select>
              ) : tenants.length > 0 ? (
                <select
                  className="form-select form-select-with-icon"
                  value={selectedTenantId}
                  onChange={(e) => handleTenantChange(e.target.value)}
                  disabled={isLoading}
                  required
                >
                  {tenants.map(tenant => (
                    <option key={tenant.id} value={tenant.id}>
                      {tenant.name} — {tenant.baseUrl}
                    </option>
                  ))}
                </select>
              ) : (
                <input
                  type="text"
                  className="form-input"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                  disabled={isLoading}
                  required
                  placeholder="https://saas-beeforce.labour.tech"
                />
              )}
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Username</label>
            <div className="input-wrapper">
              <User size={16} className="input-icon" />
              <input
                type="text"
                className="form-input"
                value={username}
                onChange={(e) => setUsername(e.target.value)}
                disabled={isLoading}
                placeholder="Enter username"
                required
              />
            </div>
          </div>

          <div className="form-group">
            <label className="form-label">Password</label>
            <div className="input-wrapper">
              <KeyRound size={16} className="input-icon" />
              <input
                type="password"
                className="form-input"
                value={password}
                onChange={(e) => setPassword(e.target.value)}
                disabled={isLoading}
                placeholder="Enter password"
                required
              />
            </div>
          </div>

          {errorMessage && (
            <div className="alert alert-error">
              <AlertTriangle size={16} className="alert-icon" />
              <div className="alert-content">
                <strong>Error:</strong> {errorMessage}
              </div>
            </div>
          )}

          <button
            type="submit"
            className="btn btn-primary btn-lg login-submit-btn"
            disabled={isLoading || isLoadingTenants}
          >
            {isLoading ? (
              <>
                <RefreshCw size={16} className="spin" />
                Authenticating session...
              </>
            ) : (
              'Sign In'
            )}
          </button>
        </form>
      </div>
    </div>
  );
}
