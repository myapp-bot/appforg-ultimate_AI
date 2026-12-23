import type { CfApp, CfAppPolicy, CfCloudEntitlements, CfLicense, CfSession, CfTrial, LicenseMode } from '../types';
import { DEFAULT_WORKER_URL, isValidSafeUrl } from '../domain/domain';

const TIMEOUT_MS = 10000;

export class CloudflareError extends Error {
  status?: number;
  constructor(message: string, status?: number) {
    super(message);
    this.name = 'CloudflareError';
    this.status = status;
  }
}

function baseUrl(workerUrl: string): string {
  const cleaned = String(workerUrl || DEFAULT_WORKER_URL).trim().replace(/\/$/, '');
  if (!isValidSafeUrl(cleaned)) {
    throw new CloudflareError('URL du Worker Cloudflare invalide (http/https requis).');
  }
  return cleaned;
}

function buildAuthHeaders(session: CfSession): Record<string, string> {
  const headers: Record<string, string> = {};
  if (session.mode === 'bearer' && session.bearerToken.trim()) {
    headers['Authorization'] = `Bearer ${session.bearerToken.trim()}`;
  } else if (session.mode === 'owner_master' && session.ownerToken.trim() && session.installationId.trim()) {
    headers['X-AppForge-Owner-Token'] = session.ownerToken.trim();
    headers['X-AppForge-Installation-ID'] = session.installationId.trim();
  }
  return headers;
}

async function cfFetch<T>(
  workerUrl: string,
  path: string,
  init: RequestInit = {},
  session?: CfSession
): Promise<{ ok: boolean; status: number; data: T | null; rawText: string }> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const authHeaders = session ? buildAuthHeaders(session) : {};
    const res = await fetch(`${baseUrl(workerUrl)}${path}`, {
      ...init,
      cache: 'no-store',
      signal: controller.signal,
      headers: {
        ...(init.body ? { 'Content-Type': 'application/json' } : {}),
        ...authHeaders,
        ...(init.headers || {}),
      },
    });
    const rawText = await res.text();
    let parsed: T | null = null;
    try {
      parsed = rawText ? (JSON.parse(rawText) as T) : null;
    } catch {
      parsed = null;
    }
    return { ok: res.ok, status: res.status, data: parsed, rawText };
  } catch (err) {
    if (err instanceof Error && err.name === 'AbortError') {
      throw new CloudflareError(`Délai dépassé (${TIMEOUT_MS / 1000} s) lors de la connexion au Worker Cloudflare.`);
    }
    throw new CloudflareError(`Worker Cloudflare injoignable : ${err instanceof Error ? err.message : String(err)}`);
  } finally {
    clearTimeout(timer);
  }
}

function assertAuthSession(session: CfSession) {
  if (session.mode === 'bearer' && !session.bearerToken.trim()) {
    throw new CloudflareError('Renseignez le jeton administrateur (conservé en mémoire uniquement).');
  }
  if (session.mode === 'owner_master' && (!session.ownerToken.trim() || !session.installationId.trim())) {
    throw new CloudflareError('Renseignez le jeton OWNER MASTER et l’identifiant d’installation.');
  }
  if (session.mode === 'none') {
    throw new CloudflareError('Connectez-vous au Worker avec un jeton administrateur ou OWNER MASTER (en mémoire d’onglet uniquement).');
  }
}

function extractError(data: unknown, rawText: string, status: number): string {
  if (data && typeof data === 'object' && 'error' in data && typeof (data as { error: unknown }).error === 'string') {
    return (data as { error: string }).error;
  }
  if (status === 401 || status === 403) return `Accès refusé par le Worker (HTTP ${status}). Vérifiez le jeton ou la licence OWNER MASTER.`;
  return `Erreur Worker (HTTP ${status}) : ${rawText.slice(0, 180)}`;
}

// ---------- Public endpoints ----------
export async function checkWorkerPublic(workerUrl: string): Promise<{
  healthOk: boolean;
  healthStatus: number;
  service?: string;
  serverTime?: string;
  configOk: boolean;
  configStatus: number;
  protocol?: string;
  publicKeyPreview?: string;
  rawConfig: string;
}> {
  const [health, cfg] = await Promise.all([
    cfFetch<{ ok?: boolean; service?: string; time?: string }>(workerUrl, '/health'),
    cfFetch<{ protocol?: string; publicKey?: unknown }>(workerUrl, '/v1/config'),
  ]);
  const pk = cfg.data?.publicKey;
  const pkStr = typeof pk === 'string' ? pk : pk ? JSON.stringify(pk) : '';
  return {
    healthOk: health.ok,
    healthStatus: health.status,
    service: health.data?.service,
    serverTime: health.data?.time,
    configOk: cfg.ok,
    configStatus: cfg.status,
    protocol: cfg.data?.protocol,
    publicKeyPreview: pkStr ? `${pkStr.slice(0, 48)}${pkStr.length > 48 ? '…' : ''}` : undefined,
    rawConfig: cfg.rawText.slice(0, 2000),
  };
}

// ---------- Authenticated Admin V3 endpoints ----------
export async function fetchCfApps(session: CfSession): Promise<CfApp[]> {
  assertAuthSession(session);
  const res = await cfFetch<{ apps?: CfApp[]; results?: CfApp[]; products?: CfApp[] } | CfApp[]>(
    session.workerUrl,
    '/admin/apps',
    { method: 'GET' },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  if (Array.isArray(res.data)) return res.data;
  if (res.data && Array.isArray(res.data.apps)) return res.data.apps;
  if (res.data && Array.isArray(res.data.products)) return res.data.products;
  if (res.data && Array.isArray(res.data.results)) return res.data.results;
  return [];
}

export async function createCfApp(
  session: CfSession,
  payload: { productId: string; name: string; description?: string }
): Promise<unknown> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    '/admin/apps',
    { method: 'POST', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return res.data;
}

export async function fetchCfAppPolicy(session: CfSession, productId: string): Promise<CfAppPolicy> {
  assertAuthSession(session);
  const res = await cfFetch<CfAppPolicy>(
    session.workerUrl,
    `/admin/apps/${encodeURIComponent(productId.toUpperCase())}/features`,
    { method: 'GET' },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return {
    productId: res.data.productId || productId.toUpperCase(),
    cloudEnabled: Boolean(res.data.cloudEnabled),
    workspaceEnabled: Boolean(res.data.workspaceEnabled),
    collaborationEnabled: Boolean(res.data.collaborationEnabled),
    maxUsers: Number(res.data.maxUsers) || 1,
    maxDevices: Number(res.data.maxDevices) || 10,
    updatedAt: res.data.updatedAt,
  };
}

export async function updateCfAppPolicy(session: CfSession, policy: Omit<CfAppPolicy, 'updatedAt'>): Promise<CfAppPolicy> {
  assertAuthSession(session);
  const res = await cfFetch<CfAppPolicy>(
    session.workerUrl,
    `/admin/apps/${encodeURIComponent(policy.productId.toUpperCase())}/features`,
    {
      method: 'PUT',
      body: JSON.stringify({
        cloudEnabled: policy.cloudEnabled,
        workspaceEnabled: policy.workspaceEnabled,
        collaborationEnabled: policy.collaborationEnabled,
        maxUsers: policy.maxUsers,
        maxDevices: policy.maxDevices,
      }),
    },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return res.data;
}

export async function fetchCfLicenses(session: CfSession, productId?: string): Promise<CfLicense[]> {
  assertAuthSession(session);
  const qs = productId ? `?productId=${encodeURIComponent(productId.toUpperCase())}` : '';
  const res = await cfFetch<{ licenses?: CfLicense[]; results?: CfLicense[] } | CfLicense[]>(
    session.workerUrl,
    `/admin/licenses${qs}`,
    { method: 'GET' },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  if (Array.isArray(res.data)) return res.data;
  if (res.data && Array.isArray(res.data.licenses)) return res.data.licenses;
  if (res.data && Array.isArray(res.data.results)) return res.data.results;
  return [];
}

export interface CreateCfLicenseResult {
  ok: boolean;
  id: string;
  productId: string;
  customerName: string;
  code: string;
  plan: string;
  licenseMode: LicenseMode;
  ownerMaster?: boolean;
  maxDevices: number;
  expiresAt: string | null;
  createdAt: string;
}

export async function createCfLicense(
  session: CfSession,
  payload: {
    productId: string;
    customerName: string;
    customerEmail?: string;
    plan: 'test_day' | 'monthly' | 'annual' | 'lifetime' | 'owner';
    licenseMode: LicenseMode;
    maxDevices: number;
    paymentReference: string;
  }
): Promise<CreateCfLicenseResult> {
  assertAuthSession(session);
  const res = await cfFetch<CreateCfLicenseResult>(
    session.workerUrl,
    '/admin/licenses',
    { method: 'POST', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return res.data;
}

export async function updateCfLicense(
  session: CfSession,
  licenseId: string,
  payload: { customerName: string; customerEmail: string; paymentReference: string; maxDevices: number }
): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function revokeCfLicense(session: CfSession, licenseId: string): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/revoke`,
    { method: 'POST' },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function fetchCfLicenseCloud(session: CfSession, licenseId: string): Promise<CfCloudEntitlements> {
  assertAuthSession(session);
  const res = await cfFetch<CfCloudEntitlements>(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/cloud`,
    { method: 'GET' },
    session
  );
  if (!res.ok || !res.data) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  return {
    enabled: Boolean(res.data.enabled),
    maxBytes: Number(res.data.maxBytes) || 0,
    requestsDay: Number(res.data.requestsDay) || 0,
  };
}

export async function updateCfLicenseCloud(
  session: CfSession,
  licenseId: string,
  payload: CfCloudEntitlements
): Promise<void> {
  assertAuthSession(session);
  const res = await cfFetch(
    session.workerUrl,
    `/admin/licenses/${encodeURIComponent(licenseId)}/cloud`,
    { method: 'PATCH', body: JSON.stringify(payload) },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
}

export async function fetchCfTrials(session: CfSession): Promise<CfTrial[]> {
  assertAuthSession(session);
  const res = await cfFetch<{ trials?: CfTrial[]; results?: CfTrial[] } | CfTrial[]>(
    session.workerUrl,
    '/admin/trials',
    { method: 'GET' },
    session
  );
  if (!res.ok) throw new CloudflareError(extractError(res.data, res.rawText, res.status), res.status);
  if (Array.isArray(res.data)) return res.data;
  if (res.data && Array.isArray(res.data.trials)) return res.data.trials;
  if (res.data && Array.isArray(res.data.results)) return res.data.results;
  return [];
}

export async function fetchCfUsageAndQuotas(session: CfSession): Promise<{ usage: unknown; quotas: unknown }> {
  assertAuthSession(session);
  const [usage, quotas] = await Promise.all([
    cfFetch(session.workerUrl, '/admin/usage', { method: 'GET' }, session),
    cfFetch(session.workerUrl, '/admin/quotas', { method: 'GET' }, session),
  ]);
  if (!usage.ok) throw new CloudflareError(extractError(usage.data, usage.rawText, usage.status), usage.status);
  if (!quotas.ok) throw new CloudflareError(extractError(quotas.data, quotas.rawText, quotas.status), quotas.status);
  return { usage: usage.data, quotas: quotas.data };
}
