interface Env {
  CANVA_CLIENT_ID?: string;
  CANVA_CLIENT_SECRET?: string;
  CANVA_ALLOWED_ORIGINS?: string;
}

interface RequestContext {
  request: Request;
  env: Env;
}

const CANVA_API_BASE = 'https://api.canva.com/rest/v1';
const DEFAULT_ALLOWED_ORIGINS = [
  'https://limee.pages.dev',
  'https://limeebox.pages.dev',
  'https://romaruss.github.io',
  'http://localhost:3000',
  'http://localhost:5175',
  'http://localhost:4175',
  'http://127.0.0.1:3000',
  'http://127.0.0.1:5175',
  'http://127.0.0.1:4175',
  'http://tauri.localhost',
  'https://tauri.localhost',
  'tauri://localhost',
];

function splitOrigins(value: string | undefined): string[] {
  return (value ?? '')
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
}

function resolveOrigin(request: Request, env: Env): string | null {
  const origin = request.headers.get('Origin');
  if (!origin) return '';
  const allowed = new Set([
    ...DEFAULT_ALLOWED_ORIGINS,
    ...splitOrigins(env.CANVA_ALLOWED_ORIGINS),
  ]);
  return allowed.has(origin) ? origin : null;
}

function corsHeaders(origin: string | null): Record<string, string> {
  if (!origin) return {};
  return {
    'Access-Control-Allow-Origin': origin,
    'Access-Control-Allow-Methods': 'POST, OPTIONS',
    'Access-Control-Allow-Headers': 'Content-Type',
    'Access-Control-Max-Age': '600',
    Vary: 'Origin',
  };
}

function json(
  body: unknown,
  status = 200,
  origin: string | null = null,
): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      'Content-Type': 'application/json; charset=utf-8',
      'Cache-Control': 'no-store',
      ...corsHeaders(origin),
    },
  });
}

function canvaError(code: string, status = 400, origin: string | null = null): Response {
  return json({ code }, status, origin);
}

function encodeBasic(id: string, secret: string): string {
  const bytes = new TextEncoder().encode(`${id}:${secret}`);
  let binary = '';
  bytes.forEach((byte) => {
    binary += String.fromCharCode(byte);
  });
  return btoa(binary);
}

async function readJson(request: Request): Promise<Record<string, unknown> | null> {
  try {
    const data = await request.json();
    return data && typeof data === 'object' ? (data as Record<string, unknown>) : null;
  } catch {
    return null;
  }
}

async function requestToken(
  env: Env,
  body: URLSearchParams,
  origin: string | null,
  exchange: boolean,
): Promise<Response> {
  if (!env.CANVA_CLIENT_ID || !env.CANVA_CLIENT_SECRET) {
    return canvaError('canva/not-configured', 503, origin);
  }
  let upstream: Response;
  try {
    upstream = await fetch(`${CANVA_API_BASE}/oauth/token`, {
      method: 'POST',
      headers: {
        Authorization: `Basic ${encodeBasic(env.CANVA_CLIENT_ID, env.CANVA_CLIENT_SECRET)}`,
        'Content-Type': 'application/x-www-form-urlencoded',
      },
      body,
    });
  } catch {
    return canvaError('canva/network', 502, origin);
  }
  let payload: unknown = null;
  try {
    payload = await upstream.json();
  } catch {
    payload = null;
  }
  if (!upstream.ok) {
    if (upstream.status === 429) return canvaError('canva/rate-limited', 429, origin);
    const error =
      payload && typeof payload === 'object' && 'error' in payload
        ? String((payload as { error?: unknown }).error ?? '')
        : '';
    if (!exchange && (error === 'invalid_grant' || upstream.status === 401)) {
      return canvaError('canva/unauthorized', 401, origin);
    }
    return canvaError('canva/auth-failed', 401, origin);
  }
  return json(payload, 200, origin);
}

async function forwardJson(
  upstream: Response,
  origin: string | null,
): Promise<Response> {
  if (upstream.status === 401) return canvaError('canva/unauthorized', 401, origin);
  if (upstream.status === 429) return canvaError('canva/rate-limited', 429, origin);
  let payload: unknown = null;
  try {
    payload = await upstream.json();
  } catch {
    payload = null;
  }
  if (!upstream.ok) {
    return canvaError('canva/upstream', 502, origin);
  }
  return json(payload ?? {}, 200, origin);
}

function isAllowedDownloadUrl(raw: string): boolean {
  try {
    const url = new URL(raw);
    return (
      url.protocol === 'https:' &&
      (url.hostname === 'canva.com' || url.hostname.endsWith('.canva.com'))
    );
  } catch {
    return false;
  }
}

async function handleDownload(
  url: string,
  origin: string | null,
): Promise<Response> {
  if (!isAllowedDownloadUrl(url)) return canvaError('canva/invalid-download', 400, origin);
  let upstream: Response;
  try {
    upstream = await fetch(url);
  } catch {
    return canvaError('canva/network', 502, origin);
  }
  if (!upstream.ok || !upstream.body) return canvaError('canva/download', 502, origin);
  const headers = new Headers(corsHeaders(origin));
  headers.set('Cache-Control', 'no-store');
  headers.set('Content-Type', upstream.headers.get('Content-Type') ?? 'image/png');
  return new Response(upstream.body, { status: 200, headers });
}

async function handleRequest(
  request: Request,
  env: Env,
  origin: string | null,
): Promise<Response> {
  const payload = await readJson(request);
  if (!payload) return canvaError('canva/invalid-request', 400, origin);
  const action = typeof payload.action === 'string' ? payload.action : '';

  if (action === 'exchange') {
    const code = typeof payload.code === 'string' ? payload.code.trim() : '';
    const verifier = typeof payload.codeVerifier === 'string' ? payload.codeVerifier : '';
    const redirectUri = typeof payload.redirectUri === 'string' ? payload.redirectUri : '';
    if (!code || !verifier || !redirectUri) {
      return canvaError('canva/invalid-request', 400, origin);
    }
    return requestToken(
      env,
      new URLSearchParams({
        grant_type: 'authorization_code',
        code,
        code_verifier: verifier,
        redirect_uri: redirectUri,
      }),
      origin,
      true,
    );
  }

  if (action === 'refresh') {
    const refreshToken = typeof payload.refreshToken === 'string' ? payload.refreshToken : '';
    if (!refreshToken) return canvaError('canva/invalid-request', 400, origin);
    return requestToken(
      env,
      new URLSearchParams({
        grant_type: 'refresh_token',
        refresh_token: refreshToken,
      }),
      origin,
      false,
    );
  }

  if (action === 'download') {
    const url = typeof payload.url === 'string' ? payload.url : '';
    return handleDownload(url, origin);
  }

  const accessToken = typeof payload.accessToken === 'string' ? payload.accessToken : '';
  if (!accessToken) return canvaError('canva/unauthorized', 401, origin);

  try {
    if (action === 'list-designs') {
      const params = new URLSearchParams({ limit: '50' });
      if (typeof payload.continuation === 'string' && payload.continuation) {
        params.set('continuation', payload.continuation);
      }
      const upstream = await fetch(`${CANVA_API_BASE}/designs?${params.toString()}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return forwardJson(upstream, origin);
    }

    if (action === 'create-export') {
      const designId = typeof payload.designId === 'string' ? payload.designId : '';
      if (!/^[A-Za-z0-9_-]{1,50}$/.test(designId)) {
        return canvaError('canva/invalid-request', 400, origin);
      }
      const rawFormat = payload.format;
      const format =
        rawFormat && typeof rawFormat === 'object'
          ? (rawFormat as Record<string, unknown>)
          : null;
      if (!format || (format.type !== 'png' && format.type !== 'pdf')) {
        return canvaError('canva/invalid-request', 400, origin);
      }
      const upstream = await fetch(`${CANVA_API_BASE}/exports`, {
        method: 'POST',
        headers: {
          Authorization: `Bearer ${accessToken}`,
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({ design_id: designId, format }),
      });
      return forwardJson(upstream, origin);
    }

    if (action === 'get-export') {
      const exportId = typeof payload.exportId === 'string' ? payload.exportId : '';
      if (!/^[A-Za-z0-9_-]{1,80}$/.test(exportId)) {
        return canvaError('canva/invalid-request', 400, origin);
      }
      const upstream = await fetch(`${CANVA_API_BASE}/exports/${exportId}`, {
        headers: { Authorization: `Bearer ${accessToken}` },
      });
      return forwardJson(upstream, origin);
    }
  } catch {
    return canvaError('canva/network', 502, origin);
  }

  return canvaError('canva/invalid-request', 400, origin);
}

export async function onRequest(context: RequestContext): Promise<Response> {
  const { request, env } = context;
  const origin = resolveOrigin(request, env);
  if (origin === null) return canvaError('canva/origin', 403, null);
  if (request.method === 'OPTIONS') {
    return new Response(null, { status: 204, headers: corsHeaders(origin) });
  }
  if (request.method !== 'POST') {
    return canvaError('canva/method', 405, origin);
  }
  return handleRequest(request, env, origin);
}
