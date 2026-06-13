export default class TokenManager {
  private token: string | null = null;
  private expiryTime: number | null = null;
  private refreshPromise: Promise<string> | null = null;
  private baseUrl: string;
  private getCredentials: () => { username: string; password: string };
  private onTokenRefresh: (msg: string) => void;

  constructor(
    baseUrl: string, 
    getCredentials: () => { username: string; password: string },
    onTokenRefresh: (msg: string) => void
  ) {
    this.baseUrl = baseUrl;
    this.getCredentials = getCredentials;
    this.onTokenRefresh = onTokenRefresh;
  }

  getBaseUrl() {
    return this.baseUrl;
  }

  async getToken(forceRefresh = false): Promise<string> {
    const now = Date.now();
    if (this.token && this.expiryTime && now < this.expiryTime && !forceRefresh) {
      return this.token;
    }

    if (this.refreshPromise) {
      return this.refreshPromise;
    }

    const { username, password } = this.getCredentials();
    if (!username || !password) {
      throw new Error("Missing authentication credentials");
    }

    this.onTokenRefresh("Generating new authorization token...");

    this.refreshPromise = (async () => {
      try {
        const response = await fetch('/api/auth', {
          method: 'POST',
          headers: { 'Content-Type': 'application/json' },
          body: JSON.stringify({ username, password, baseUrl: this.baseUrl })
        });
        
        if (!response.ok) {
          const data = await response.json();
          throw new Error(data.error || 'Authentication failed');
        }

        const data = await response.json();
        this.token = data.access_token;
        // 25 minutes validity - 1 minute safety buffer
        this.expiryTime = Date.now() + 24 * 60 * 1000;
        this.onTokenRefresh("Token refreshed successfully.");
        return this.token!;
      } finally {
        this.refreshPromise = null;
      }
    })();

    return this.refreshPromise;
  }

  expireToken() {
    this.expiryTime = 0;
  }
}
