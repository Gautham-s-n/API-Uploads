import { useState, useEffect } from 'react';
import {
  Settings,
  Plus,
  Pencil,
  Trash2,
  Save,
  RefreshCw,
  AlertTriangle,
  CheckCircle,
  Globe,
  KeyRound,
  X,
  Sun,
  Moon
} from 'lucide-react';
import TokenManager from '../common/TokenManager';

interface AdminPageProps {
  tokenManager: TokenManager;
  theme: 'dark' | 'light';
  onThemeChange: (theme: 'dark' | 'light') => void;
}

interface Tenant {
  id: string;
  name: string;
  baseUrl: string;
  basicAuth: string;
}

interface AppSettings {
  defaultTheme: 'dark' | 'light';
  defaultWorkers: number;
  defaultRetryLimit: number;
  defaultRetryDelay: number;
}

const emptyTenant = (): Tenant => ({
  id: `tenant-${Date.now()}`,
  name: '',
  baseUrl: '',
  basicAuth: 'Basic '
});

export default function AdminPage({ theme, onThemeChange }: AdminPageProps) {
  const [tenants, setTenants] = useState<Tenant[]>([]);
  const [settings, setSettings] = useState<AppSettings>({
    defaultTheme: 'dark',
    defaultWorkers: 5,
    defaultRetryLimit: 3,
    defaultRetryDelay: 2
  });

  const [isLoading, setIsLoading] = useState(true);
  const [tenantsSaving, setTenantsSaving] = useState(false);
  const [settingsSaving, setSettingsSaving] = useState(false);
  const [error, setError] = useState('');
  const [successMsg, setSuccessMsg] = useState('');

  const [editingTenant, setEditingTenant] = useState<Tenant | null>(null);
  const [isCreating, setIsCreating] = useState(false);

  const loadConfig = async () => {
    setIsLoading(true);
    setError('');
    try {
      const [tenantsRes, settingsRes] = await Promise.all([
        fetch('/api/config/tenants'),
        fetch('/api/config/settings')
      ]);

      if (!tenantsRes.ok) throw new Error('Failed to load tenants');
      if (!settingsRes.ok) throw new Error('Failed to load settings');

      const tenantsData = await tenantsRes.json();
      const settingsData = await settingsRes.json();

      setTenants(Array.isArray(tenantsData) ? tenantsData : []);
      setSettings({
        defaultTheme: settingsData.defaultTheme === 'light' ? 'light' : 'dark',
        defaultWorkers: settingsData.defaultWorkers ?? 5,
        defaultRetryLimit: settingsData.defaultRetryLimit ?? 3,
        defaultRetryDelay: settingsData.defaultRetryDelay ?? 2
      });
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to load configuration');
    } finally {
      setIsLoading(false);
    }
  };

  useEffect(() => {
    loadConfig();
  }, []);

  const showSuccess = (msg: string) => {
    setSuccessMsg(msg);
    setTimeout(() => setSuccessMsg(''), 3000);
  };

  const saveTenants = async (updated: Tenant[]) => {
    setTenantsSaving(true);
    setError('');
    try {
      const res = await fetch('/api/config/tenants', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(updated)
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to save tenants');
      }
      setTenants(updated);
      showSuccess('Tenants saved successfully');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save tenants');
    } finally {
      setTenantsSaving(false);
    }
  };

  const handleSaveTenants = () => saveTenants(tenants);

  const handleDeleteTenant = (id: string) => {
    if (!window.confirm('Delete this tenant? This cannot be undone.')) return;
    const updated = tenants.filter(t => t.id !== id);
    saveTenants(updated);
  };

  const openCreate = () => {
    setEditingTenant(emptyTenant());
    setIsCreating(true);
  };

  const openEdit = (tenant: Tenant) => {
    setEditingTenant({ ...tenant });
    setIsCreating(false);
  };

  const closeDialog = () => {
    setEditingTenant(null);
    setIsCreating(false);
  };

  const handleDialogSave = () => {
    if (!editingTenant) return;
    if (!editingTenant.name.trim() || !editingTenant.baseUrl.trim() || !editingTenant.basicAuth.trim()) {
      setError('Name, Base URL, and Basic Auth are required.');
      return;
    }

    let updated: Tenant[];
    if (isCreating) {
      updated = [...tenants, editingTenant];
    } else {
      updated = tenants.map(t => (t.id === editingTenant.id ? editingTenant : t));
    }

    saveTenants(updated);
    closeDialog();
  };

  const handleSaveSettings = async () => {
    setSettingsSaving(true);
    setError('');
    try {
      const res = await fetch('/api/config/settings', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(settings)
      });
      if (!res.ok) {
        const data = await res.json();
        throw new Error(data.error || 'Failed to save settings');
      }
      showSuccess('Settings saved successfully');
    } catch (err: unknown) {
      setError(err instanceof Error ? err.message : 'Failed to save settings');
    } finally {
      setSettingsSaving(false);
    }
  };

  if (isLoading) {
    return (
      <div className="admin-grid" style={{ alignItems: 'center', justifyContent: 'center', minHeight: '300px' }}>
        <RefreshCw size={24} className="spin" style={{ animation: 'spin 1.5s linear infinite', color: 'var(--primary-text)' }} />
      </div>
    );
  }

  return (
    <div className="admin-grid">
      {error && (
        <div className="alert alert-error">
          <AlertTriangle size={16} className="alert-icon" />
          <div className="alert-content">{error}</div>
        </div>
      )}

      {successMsg && (
        <div className="alert alert-success">
          <CheckCircle size={16} className="alert-icon" />
          <div className="alert-content">{successMsg}</div>
        </div>
      )}

      {/* Tenants Section */}
      <div className="card-panel">
        <div className="card-header">
          <h3 className="card-title"><Globe size={16} /> Tenant Configuration</h3>
          <div style={{ display: 'flex', gap: '8px' }}>
            <button className="btn btn-secondary" onClick={loadConfig} style={{ padding: '6px 12px', fontSize: '12px' }}>
              <RefreshCw size={14} /> Reload
            </button>
            <button className="btn btn-primary" onClick={openCreate} style={{ padding: '6px 12px', fontSize: '12px' }}>
              <Plus size={14} /> Add Tenant
            </button>
            <button
              className="btn btn-success"
              onClick={handleSaveTenants}
              disabled={tenantsSaving}
              style={{ padding: '6px 12px', fontSize: '12px' }}
            >
              {tenantsSaving ? <RefreshCw size={14} className="spin" /> : <Save size={14} />}
              Save Tenants
            </button>
          </div>
        </div>

        <div className="admin-table-container">
          <table className="admin-table">
            <thead>
              <tr>
                <th>Name</th>
                <th>Base URL</th>
                <th>Basic Auth</th>
                <th style={{ width: '100px' }}>Actions</th>
              </tr>
            </thead>
            <tbody>
              {tenants.length === 0 ? (
                <tr>
                  <td colSpan={4} style={{ textAlign: 'center', color: 'var(--text-muted)', padding: '24px' }}>
                    No tenants configured. Click "Add Tenant" to create one.
                  </td>
                </tr>
              ) : (
                tenants.map(tenant => (
                  <tr key={tenant.id}>
                    <td><span className="badge badge-primary">{tenant.name}</span></td>
                    <td style={{ fontFamily: 'JetBrains Mono, monospace', fontSize: '12px' }}>{tenant.baseUrl}</td>
                    <td>
                      <span className="badge badge-secondary" title={tenant.basicAuth}>
                        {tenant.basicAuth.substring(0, 20)}…
                      </span>
                    </td>
                    <td>
                      <div style={{ display: 'flex', gap: '6px' }}>
                        <button
                          className="btn btn-secondary"
                          onClick={() => openEdit(tenant)}
                          style={{ padding: '6px', width: '32px', height: '32px' }}
                          title="Edit"
                        >
                          <Pencil size={14} />
                        </button>
                        <button
                          className="btn btn-danger"
                          onClick={() => handleDeleteTenant(tenant.id)}
                          style={{ padding: '6px', width: '32px', height: '32px' }}
                          title="Delete"
                        >
                          <Trash2 size={14} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Settings Section */}
      <div className="card-panel">
        <div className="card-header">
          <h3 className="card-title"><Settings size={16} /> System Settings</h3>
          <button
            className="btn btn-success"
            onClick={handleSaveSettings}
            disabled={settingsSaving}
            style={{ padding: '6px 12px', fontSize: '12px' }}
          >
            {settingsSaving ? <RefreshCw size={14} className="spin" /> : <Save size={14} />}
            Save Settings
          </button>
        </div>

        <div className="settings-grid">
          <div className="form-group settings-theme-group">
            <label className="form-label">Default Theme</label>
            <div className="theme-segment">
              <button
                type="button"
                className={`theme-segment-btn ${settings.defaultTheme === 'dark' ? 'active' : ''}`}
                onClick={() => {
                  setSettings(s => ({ ...s, defaultTheme: 'dark' }));
                  onThemeChange('dark');
                }}
              >
                <Moon size={15} />
                Dark
              </button>
              <button
                type="button"
                className={`theme-segment-btn ${settings.defaultTheme === 'light' ? 'active' : ''}`}
                onClick={() => {
                  setSettings(s => ({ ...s, defaultTheme: 'light' }));
                  onThemeChange('light');
                }}
              >
                <Sun size={15} />
                Light
              </button>
            </div>
            <span className="settings-hint">
              Currently active: {theme === 'dark' ? 'Dark' : 'Light'} mode
            </span>
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>Default Workers</span>
              <span className="slider-val">{settings.defaultWorkers}</span>
            </div>
            <input
              type="range"
              min="1"
              max="20"
              value={settings.defaultWorkers}
              onChange={e => setSettings(s => ({ ...s, defaultWorkers: parseInt(e.target.value) }))}
              className="slider-input"
            />
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>Default Retry Limit</span>
              <span className="slider-val">{settings.defaultRetryLimit}</span>
            </div>
            <input
              type="range"
              min="1"
              max="10"
              value={settings.defaultRetryLimit}
              onChange={e => setSettings(s => ({ ...s, defaultRetryLimit: parseInt(e.target.value) }))}
              className="slider-input"
            />
          </div>

          <div className="slider-group">
            <div className="slider-info">
              <span>Default Retry Delay</span>
              <span className="slider-val">{settings.defaultRetryDelay}s</span>
            </div>
            <input
              type="range"
              min="1"
              max="10"
              value={settings.defaultRetryDelay}
              onChange={e => setSettings(s => ({ ...s, defaultRetryDelay: parseInt(e.target.value) }))}
              className="slider-input"
            />
          </div>
        </div>
      </div>

      {/* Edit / Create Dialog */}
      {editingTenant && (
        <div className="admin-dialog-overlay" onClick={closeDialog}>
          <div className="admin-dialog" onClick={e => e.stopPropagation()}>
            <div className="card-header">
              <h3 className="card-title">
                <KeyRound size={16} />
                {isCreating ? 'Create Tenant' : 'Edit Tenant'}
              </h3>
              <button className="btn btn-secondary" onClick={closeDialog} style={{ padding: '6px', width: '32px', height: '32px' }}>
                <X size={14} />
              </button>
            </div>

            <div className="form-group">
              <label className="form-label">Display Name</label>
              <input
                type="text"
                className="form-input form-input-no-icon"
                value={editingTenant.name}
                onChange={e => setEditingTenant(t => t ? { ...t, name: e.target.value } : t)}
                placeholder="e.g. BeeForce Production"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Base URL</label>
              <input
                type="text"
                className="form-input form-input-no-icon"
                value={editingTenant.baseUrl}
                onChange={e => setEditingTenant(t => t ? { ...t, baseUrl: e.target.value } : t)}
                placeholder="https://saas-beeforce.example.com"
              />
            </div>

            <div className="form-group">
              <label className="form-label">Basic Auth Header</label>
              <input
                type="text"
                className="form-input form-input-no-icon"
                value={editingTenant.basicAuth}
                onChange={e => setEditingTenant(t => t ? { ...t, basicAuth: e.target.value } : t)}
                placeholder="Basic ..."
              />
            </div>

            <div style={{ display: 'flex', gap: '10px', justifyContent: 'flex-end' }}>
              <button className="btn btn-secondary" onClick={closeDialog}>Cancel</button>
              <button className="btn btn-primary" onClick={handleDialogSave}>
                <Save size={14} /> {isCreating ? 'Create' : 'Update'}
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
