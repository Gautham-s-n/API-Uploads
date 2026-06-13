import TokenManager from './TokenManager';

export async function makeApiRequestWithRetry(
  url: string,
  method: 'GET' | 'POST',
  params: Record<string, string> | null = null,
  body: any = null,
  tokenManager: TokenManager,
  maxRetries = 3,
  retryDelaySeconds = 2,
  onLog: (msg: string, type: 'info' | 'warning' | 'error' | 'success') => void
): Promise<{ ok: boolean; status: number; data: any; error?: string }> {
  for (let attempt = 0; attempt < maxRetries; attempt++) {
    try {
      const token = await tokenManager.getToken();
      const headers: Record<string, string> = {
        'Authorization': `Bearer ${token}`,
        'X-Target-Base-Url': tokenManager.getBaseUrl()
      };

      let requestUrl = url;
      if (params) {
        const query = new URLSearchParams(params).toString();
        requestUrl = `${url}?${query}`;
      }

      const fetchOptions: RequestInit = {
        method,
        headers,
      };

      if (body) {
        fetchOptions.headers = {
          ...fetchOptions.headers,
          'Content-Type': 'application/json'
        };
        fetchOptions.body = JSON.stringify(body);
      }

      const response = await fetch(requestUrl, fetchOptions);

      // 401 Unauthorized - Force token refresh and retry
      if (response.status === 401) {
        onLog("Received 401 Unauthorized. Refreshing token...", "warning");
        tokenManager.expireToken();
        await tokenManager.getToken(true);
        if (attempt < maxRetries - 1) continue;
        return { ok: false, status: 401, data: 'Unauthorized after token refresh' };
      }

      const contentType = response.headers.get('content-type');
      let data;
      if (contentType && contentType.includes('application/json')) {
        data = await response.json();
      } else {
        data = await response.text();
      }

      if (response.ok) {
        return { ok: true, status: response.status, data };
      }

      // Retryable status codes (Server Errors & Rate Limits)
      const retryStatusCodes = [429, 500, 502, 503, 504];
      if (retryStatusCodes.includes(response.status) && attempt < maxRetries - 1) {
        const delay = response.status === 429 
          ? retryDelaySeconds * 2 * 1000 
          : retryDelaySeconds * 1000;
        
        onLog(`API Error ${response.status}. Retrying in ${delay / 1000}s (Attempt ${attempt + 1}/${maxRetries})`, "warning");
        await new Promise(r => setTimeout(r, delay));
        continue;
      }

      return { ok: false, status: response.status, data };
    } catch (err: any) {
      if (attempt < maxRetries - 1) {
        onLog(`Connection Error: ${err.message || err}. Retrying in ${retryDelaySeconds}s...`, "warning");
        await new Promise(r => setTimeout(r, retryDelaySeconds * 1000));
        continue;
      }
      return { ok: false, status: 0, data: null, error: err.message || 'Connection Error' };
    }
  }
  return { ok: false, status: 0, data: null, error: 'Max retries exhausted' };
}
