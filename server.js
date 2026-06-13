import express from 'express';
import cors from 'cors';
import path from 'path';
import fs from 'fs';
import { fileURLToPath } from 'url';

const __filename = fileURLToPath(import.meta.url);
const __dirname = path.dirname(__filename);

const CONFIG_DIR = path.join(__dirname, 'config');
const TENANTS_FILE = path.join(CONFIG_DIR, 'tenants.json');
const SETTINGS_FILE = path.join(CONFIG_DIR, 'settings.json');

// Ensure config dir exists
if (!fs.existsSync(CONFIG_DIR)) {
  fs.mkdirSync(CONFIG_DIR, { recursive: true });
}

// Ensure default tenants file exists
if (!fs.existsSync(TENANTS_FILE)) {
  const defaultTenants = [
    {
      id: 'default',
      name: 'BeeForce Lab Tech',
      baseUrl: 'https://saas-beeforce.labour.tech',
      basicAuth: 'Basic ZXh0ZXJuYWwtY2xpZW50Ojg1dDQkS2JTWmtWRHNCdUQ='
    }
  ];
  fs.writeFileSync(TENANTS_FILE, JSON.stringify(defaultTenants, null, 2));
}

// Ensure default settings file exists
if (!fs.existsSync(SETTINGS_FILE)) {
  const defaultSettings = {
    defaultTheme: 'dark',
    defaultWorkers: 5,
    defaultRetryLimit: 3,
    defaultRetryDelay: 2
  };
  fs.writeFileSync(SETTINGS_FILE, JSON.stringify(defaultSettings, null, 2));
}

const app = express();
const PORT = process.env.PORT || 3001;

// Middlewares
app.use(cors());
app.use(express.json({ limit: '50mb' }));

// Helper function to extract headers and proxy calls
async function handleProxyRequest(req, res, targetUrl, method, body = null) {
  const authHeader = req.headers['authorization'];
  const targetBaseUrl = req.headers['x-target-base-url'] || 'https://saas-beeforce.labour.tech';
  
  const headers = {
    'Authorization': authHeader || '',
    'Content-Type': 'application/json',
  };

  const url = `${targetBaseUrl}${targetUrl}`;

  try {
    const fetchOptions = {
      method,
      headers,
    };

    if (body && (method === 'POST' || method === 'PUT')) {
      fetchOptions.body = JSON.stringify(body);
    }

    const response = await fetch(url, fetchOptions);
    const contentType = response.headers.get('content-type');
    
    let responseData;
    if (contentType && contentType.includes('application/json')) {
      responseData = await response.json();
    } else {
      responseData = await response.text();
    }

    res.status(response.status);
    if (contentType && contentType.includes('application/json')) {
      res.json(responseData);
    } else {
      res.send(responseData);
    }
  } catch (error) {
    console.error(`Proxy Error for ${method} ${url}:`, error);
    res.status(500).json({
      error: error.message || 'Internal Server Error during proxy request'
    });
  }
}

// 1. Authentication Endpoint
app.post('/api/auth', async (req, res) => {
  const { username, password, baseUrl } = req.body;
  const targetBaseUrl = baseUrl || 'https://saas-beeforce.labour.tech';
  const authUrl = `${targetBaseUrl}/authorization-server/oauth/token`;
  
  // Basic Auth header lookup
  let basicAuth = 'Basic ZXh0ZXJuYWwtY2xpZW50Ojg1dDQkS2JTWmtWRHNCdUQ=';
  try {
    if (fs.existsSync(TENANTS_FILE)) {
      const tenants = JSON.parse(fs.readFileSync(TENANTS_FILE, 'utf8'));
      const tenant = tenants.find(t => t.baseUrl.trim() === targetBaseUrl.trim());
      if (tenant && tenant.basicAuth) {
        basicAuth = tenant.basicAuth;
      }
    }
  } catch (err) {
    console.error('Error reading tenants file during auth:', err);
  }

  try {
    const params = new URLSearchParams({
      username,
      password,
      grant_type: 'password'
    });

    const response = await fetch(`${authUrl}?${params.toString()}`, {
      method: 'POST',
      headers: {
        'Authorization': basicAuth,
      }
    });

    const data = await response.json();

    if (response.ok) {
      res.status(200).json(data);
    } else {
      res.status(response.status).json({
        error: data.error_description || data.error || 'Authentication failed'
      });
    }
  } catch (error) {
    console.error('Authentication Proxy Error:', error);
    res.status(500).json({ error: 'Failed to connect to authentication server: ' + error.message });
  }
});

// 2. Employee Verification Proxy
app.get('/api/proxy/employees', async (req, res) => {
  const query = new URLSearchParams(req.query).toString();
  await handleProxyRequest(req, res, `/web-client/restProxy/employees?${query}`, 'GET');
});

// 3. Timecard Fetch Proxy
app.get('/api/proxy/timecards', async (req, res) => {
  const query = new URLSearchParams(req.query).toString();
  await handleProxyRequest(req, res, `/web-client/restProxy/timecards/?${query}`, 'GET');
});

// 4. Timecard Update Proxy
app.post('/api/proxy/timecards', async (req, res) => {
  await handleProxyRequest(req, res, '/resource-server/api/timecards', 'POST', req.body);
});

// 5. Paycodes List Proxy
app.get('/api/proxy/paycodes', async (req, res) => {
  const query = new URLSearchParams(req.query).toString();
  const queryStr = query ? `?${query}` : '';
  await handleProxyRequest(req, res, `/web-client/restProxy/paycodes${queryStr}`, 'GET');
});

// 6. Admin Config - Get Tenants
app.get('/api/config/tenants', (req, res) => {
  try {
    const data = fs.readFileSync(TENANTS_FILE, 'utf8');
    res.json(JSON.parse(data));
  } catch (error) {
    res.status(500).json({ error: 'Failed to read tenants config: ' + error.message });
  }
});

// 7. Admin Config - Save Tenants
app.post('/api/config/tenants', (req, res) => {
  try {
    const tenants = req.body;
    if (!Array.isArray(tenants)) {
      return res.status(400).json({ error: 'Tenants must be an array' });
    }
    for (const tenant of tenants) {
      if (!tenant || typeof tenant.baseUrl !== 'string' || typeof tenant.basicAuth !== 'string') {
        return res.status(400).json({ error: 'Each tenant must have baseUrl and basicAuth strings' });
      }
    }
    fs.writeFileSync(TENANTS_FILE, JSON.stringify(tenants, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save tenants config: ' + error.message });
  }
});

// 8. Admin Config - Get Settings
app.get('/api/config/settings', (req, res) => {
  try {
    const data = fs.readFileSync(SETTINGS_FILE, 'utf8');
    res.json(JSON.parse(data));
  } catch (error) {
    res.status(500).json({ error: 'Failed to read settings config: ' + error.message });
  }
});

// 9. Admin Config - Save Settings
app.post('/api/config/settings', (req, res) => {
  try {
    const settings = req.body;
    fs.writeFileSync(SETTINGS_FILE, JSON.stringify(settings, null, 2));
    res.json({ success: true });
  } catch (error) {
    res.status(500).json({ error: 'Failed to save settings config: ' + error.message });
  }
});

// Serve static assets in production
const distPath = path.join(__dirname, 'dist');
app.use(express.static(distPath));

// Fallback to React app index.html for SPA routing
app.use((req, res) => {
  const indexPath = path.join(distPath, 'index.html');
  res.sendFile(indexPath, (err) => {
    if (err) {
      // If dist folder doesn't exist (e.g. in dev mode), return a simple message
      res.status(404).send('Vite Dev Server is running. Please access the app on the Vite port (usually 5173).');
    }
  });
});

app.listen(PORT, () => {
  console.log(`===================================================`);
  console.log(`🚀 Proxy Server running at http://localhost:${PORT}`);
  console.log(`===================================================`);
});
