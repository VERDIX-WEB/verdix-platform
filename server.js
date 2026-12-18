'use strict';

const http = require('node:http');
const fs = require('node:fs');
const path = require('node:path');

const PORT = Number(process.env.PORT || 10000);
const HOST = '0.0.0.0';
const ROOT = path.join(__dirname, 'public');
const SUPABASE_URL = String(process.env.SUPABASE_URL || '').replace(/\/+$/, '');
const SUPABASE_KEY = process.env.SUPABASE_PUBLISHABLE_KEY || process.env.SUPABASE_ANON_KEY || '';

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.webp': 'image/webp',
  '.glb': 'model/gltf-binary',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json; charset=utf-8',
  '.xml': 'application/xml; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8'
};

const leadWindows = new Map();
const WINDOW_MS = 15 * 60 * 1000;
const MAX_LEADS_PER_WINDOW = 5;

function headers(res, type = 'application/json; charset=utf-8') {
  res.setHeader('Content-Type', type);
  res.setHeader('X-Content-Type-Options', 'nosniff');
  res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
  res.setHeader('X-Frame-Options', 'SAMEORIGIN');
  res.setHeader('X-Permitted-Cross-Domain-Policies', 'none');
  res.setHeader('Origin-Agent-Cluster', '?1');
  if (process.env.RENDER_SERVICE_ID) res.setHeader('Strict-Transport-Security', 'max-age=31536000');
  res.setHeader('Permissions-Policy', 'camera=(self), microphone=(), geolocation=()');
  res.setHeader('Cross-Origin-Opener-Policy', 'same-origin');
  res.setHeader('Content-Security-Policy',
    "default-src 'self'; base-uri 'self'; object-src 'none'; frame-ancestors 'self'; " +
    "script-src 'self' 'unsafe-inline' https://esm.sh https://ajax.googleapis.com; worker-src 'self' blob:; style-src 'self' 'unsafe-inline'; " +
    "img-src 'self' data: https:; connect-src 'self' https://*.supabase.co wss://*.supabase.co https://esm.sh; " +
    "frame-src 'none'; form-action 'self'; upgrade-insecure-requests");
}

function sendJson(res, status, payload) {
  headers(res);
  res.setHeader('Cache-Control', 'no-store');
  res.writeHead(status);
  res.end(JSON.stringify(payload));
}

function readJson(req, maxBytes = 16384) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', chunk => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(Object.assign(new Error('Payload too large'), { status: 413 }));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8') || '{}'));
      } catch {
        reject(Object.assign(new Error('Invalid JSON'), { status: 400 }));
      }
    });
    req.on('error', reject);
  });
}

function clientIp(req) {
  const forwarded = String(req.headers['x-forwarded-for'] || '').split(',').map(value => value.trim()).filter(Boolean);
  return forwarded[forwarded.length - 1] || req.socket.remoteAddress || 'unknown';
}

function allowLead(ip) {
  const now = Date.now();
  const record = leadWindows.get(ip);
  if (!record || now - record.startedAt > WINDOW_MS) {
    leadWindows.set(ip, { startedAt: now, count: 1 });
    return true;
  }
  if (record.count >= MAX_LEADS_PER_WINDOW) return false;
  record.count += 1;
  return true;
}

function clean(value, max) {
  return String(value ?? '').trim().slice(0, max);
}

async function submitCompanyLead(payload) {
  if (!SUPABASE_URL || !SUPABASE_KEY) {
    throw Object.assign(new Error('Database connection is not configured'), { status: 503 });
  }
  const response = await fetch(SUPABASE_URL + '/rest/v1/company_leads', {
    method: 'POST',
    headers: {
      apikey: SUPABASE_KEY,
      Authorization: 'Bearer ' + SUPABASE_KEY,
      'Content-Type': 'application/json',
      Prefer: 'return=minimal'
    },
    body: JSON.stringify(payload),
    signal: AbortSignal.timeout(10000)
  });
  if (!response.ok) {
    const body = await response.text();
    let reason = 'The request could not be saved';
    try {
      const parsed = JSON.parse(body);
      reason = parsed.message || parsed.details || reason;
    } catch {}
    const err = new Error(reason);
    err.status = response.status >= 500 ? 502 : 400;
    throw err;
  }
  return true;
}

function serveFile(req, res, pathname) {
  const routes = {
    '/': 'index.html',
    '/rewards': 'rewards.html',
    '/rewards/': 'rewards.html',
    '/admin': 'admin.html',
    '/admin/': 'admin.html',
    '/privacy': 'privacy.html',
    '/privacy/': 'privacy.html'
  };
  const requested = routes[pathname] || pathname.replace(/^\/+/, '');
  const resolved = path.resolve(ROOT, requested);
  if (!resolved.startsWith(ROOT + path.sep) && resolved !== path.join(ROOT, 'index.html')) {
    sendJson(res, 403, { error: 'Forbidden' });
    return;
  }
  fs.readFile(resolved, (err, data) => {
    if (err) {
      sendJson(res, 404, { error: 'Not found' });
      return;
    }
    headers(res, MIME[path.extname(resolved).toLowerCase()] || 'application/octet-stream');
    res.setHeader('Cache-Control', resolved.endsWith('.html') ? 'no-store' : 'public, max-age=300');
    res.writeHead(200);
    res.end(data);
  });
}

const server = http.createServer(async (req, res) => {
  const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));

  if (req.method === 'GET' && url.pathname === '/healthz') {
    sendJson(res, 200, { status: 'ok', service: 'verdix-platform' });
    return;
  }

  if (req.method === 'GET' && url.pathname === '/api/config') {
    sendJson(res, 200, {
      supabaseUrl: SUPABASE_URL || null,
      publishableKey: SUPABASE_KEY || null,
      configured: Boolean(SUPABASE_URL && SUPABASE_KEY)
    });
    return;
  }

  if (req.method === 'POST' && url.pathname === '/api/company-leads') {
    const origin = req.headers.origin;
    if (origin && req.headers.host && new URL(origin).host !== req.headers.host) {
      sendJson(res, 403, { error: 'Invalid request origin' });
      return;
    }
    if (!allowLead(clientIp(req))) {
      sendJson(res, 429, { error: 'Too many requests. Please try again later.' });
      return;
    }
    try {
      const body = await readJson(req);
      if (clean(body.website, 200)) {
        sendJson(res, 400, { error: 'Invalid submission.' });
        return;
      }
      const payload = {
        company_name: clean(body.companyName, 160),
        contact_name: clean(body.contactName, 120),
        contact_email: clean(body.email, 254).toLowerCase(),
        contact_phone: clean(body.phone, 20),
        company_type: clean(body.companyType, 80),
        city: clean(body.city, 100),
        estimated_bins: body.estimatedBins === '' || body.estimatedBins == null ? null : Number(body.estimatedBins),
        notes: clean(body.notes, 2000)
      };
      if (!payload.company_name || !payload.contact_name || !payload.contact_email ||
          !payload.contact_phone || !payload.company_type || !payload.city) {
        sendJson(res, 400, { error: 'Please complete all required fields.' });
        return;
      }
      if (payload.estimated_bins !== null &&
          (!Number.isSafeInteger(payload.estimated_bins) || payload.estimated_bins < 0 || payload.estimated_bins > 100000)) {
        sendJson(res, 400, { error: 'Estimated bin count is invalid.' });
        return;
      }
      if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(payload.contact_email)) {
        sendJson(res, 400, { error: 'Enter a valid email address.' });
        return;
      }
      if (!/^\+[1-9]\d{7,14}$/.test(payload.contact_phone)) {
        sendJson(res, 400, { error: 'Use a valid international phone number.' });
        return;
      }
      if (payload.company_name.length < 2 || payload.contact_name.length < 2 ||
          payload.company_type.length < 2 || payload.city.length < 2) {
        sendJson(res, 400, { error: 'Please enter valid company and contact details.' });
        return;
      }
      await submitCompanyLead(payload);
      sendJson(res, 201, { success: true });
    } catch (error) {
      sendJson(res, error.status || 500, {
        error: error.status && error.status < 500 ? error.message : 'Unable to submit your request right now.'
      });
    }
    return;
  }

  if (req.method !== 'GET' && req.method !== 'HEAD') {
    sendJson(res, 405, { error: 'Method not allowed' });
    return;
  }

  serveFile(req, res, decodeURIComponent(url.pathname));
});

server.listen(PORT, HOST, () => {
  console.log('VERDIX listening on ' + HOST + ':' + PORT);
});

process.on('SIGTERM', () => server.close(() => process.exit(0)));
process.on('SIGINT', () => server.close(() => process.exit(0)));
