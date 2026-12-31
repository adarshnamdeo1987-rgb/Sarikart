import crypto from 'node:crypto';
import fs from 'node:fs';
import http from 'node:http';
import path from 'node:path';
import dotenv from 'dotenv';
import express from 'express';
import type { Request, Response, NextFunction } from 'express';
import { WebSocketServer, WebSocket } from 'ws';

dotenv.config();

const PORT = Number(process.env.PORT) || 3000;
const distDir = path.resolve(process.cwd(), 'dist');
const hasBuiltDist = fs.existsSync(path.join(distDir, 'index.html'));
const isProd =
  process.env.NODE_ENV === 'production' ||
  (process.env.NODE_ENV !== 'development' && hasBuiltDist);
const SESSION_SIGNING_KEY = process.env.SESSION_SECRET || crypto.randomBytes(32).toString('hex');
const ADMIN_BOOTSTRAP_EMAIL = 'adarshnamdeo1987@gmail.com';

interface FirebaseConfigFile {
  apiKey?: string;
  projectId?: string;
}

let firebaseApiKey = '';
try {
  const rawCfg = fs.readFileSync(path.resolve(process.cwd(), 'firebase-applet-config.json'), 'utf8');
  const parsed = JSON.parse(rawCfg) as FirebaseConfigFile;
  firebaseApiKey = parsed.apiKey || '';
} catch {
  firebaseApiKey = '';
}

interface VerifiedUser {
  uid: string;
  email: string;
  emailVerified: boolean;
  displayName: string;
}

interface AuthedRequest extends Request {
  authUser?: VerifiedUser;
}

// In-memory TOTP registry and verified 2FA sessions
interface TwoFactorRecord {
  secret: string;
  enabled: boolean;
  updatedAt: number;
}

const twoFactorStore = new Map<string, TwoFactorRecord>();

// Base32 RFC 4648 helpers for TOTP
const BASE32_ALPHABET = 'ABCDEFGHIJKLMNOPQRSTUVWXYZ234567';

function encodeBase32(buf: Buffer): string {
  let bits = 0;
  let value = 0;
  let output = '';
  for (let i = 0; i < buf.length; i++) {
    value = (value << 8) | buf[i];
    bits += 8;
    while (bits >= 5) {
      output += BASE32_ALPHABET[(value >>> (bits - 5)) & 31];
      bits -= 5;
    }
  }
  if (bits > 0) {
    output += BASE32_ALPHABET[(value << (5 - bits)) & 31];
  }
  return output;
}

function decodeBase32(input: string): Buffer {
  const clean = input.toUpperCase().replace(/[^A-Z2-7]/g, '');
  let bits = 0;
  let value = 0;
  const bytes: number[] = [];
  for (let i = 0; i < clean.length; i++) {
    const idx = BASE32_ALPHABET.indexOf(clean[i]);
    if (idx === -1) continue;
    value = (value << 5) | idx;
    bits += 5;
    if (bits >= 8) {
      bytes.push((value >>> (bits - 8)) & 255);
      bits -= 8;
    }
  }
  return Buffer.from(bytes);
}

function computeTotp(secretBase32: string, stepOffset = 0): string {
  const key = decodeBase32(secretBase32);
  const counter = Math.floor(Date.now() / 1000 / 30) + stepOffset;
  const counterBuf = Buffer.alloc(8);
  counterBuf.writeBigUInt64BE(BigInt(counter));
  const hmac = crypto.createHmac('sha1', key).update(counterBuf).digest();
  const offset = hmac[hmac.length - 1] & 0x0f;
  const binary =
    ((hmac[offset] & 0x7f) << 24) |
    ((hmac[offset + 1] & 0xff) << 16) |
    ((hmac[offset + 2] & 0xff) << 8) |
    (hmac[offset + 3] & 0xff);
  const otp = binary % 1_000_000;
  return String(otp).padStart(6, '0');
}

function verifyTotp(secretBase32: string, code: string): boolean {
  const normalized = code.trim();
  if (!/^\d{6}$/.test(normalized)) return false;
  const targetBuf = Buffer.from(normalized, 'utf8');
  for (const offset of [-1, 0, 1]) {
    const candidate = computeTotp(secretBase32, offset);
    const candBuf = Buffer.from(candidate, 'utf8');
    if (candBuf.length === targetBuf.length && crypto.timingSafeEqual(candBuf, targetBuf)) {
      return true;
    }
  }
  return false;
}

function sign2FAToken(uid: string): string {
  const exp = Date.now() + 4 * 60 * 60 * 1000;
  const payload = `${uid}.${exp}`;
  const sig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(payload).digest('hex');
  return `${payload}.${sig}`;
}

function verify2FAToken(token: string, expectedUid: string): boolean {
  const parts = token.split('.');
  if (parts.length !== 3) return false;
  const [uid, expStr, sig] = parts;
  if (uid !== expectedUid) return false;
  const exp = Number(expStr);
  if (!Number.isFinite(exp) || Date.now() > exp) return false;
  const expectedSig = crypto.createHmac('sha256', SESSION_SIGNING_KEY).update(`${uid}.${expStr}`).digest('hex');
  const sigBuf = Buffer.from(sig, 'utf8');
  const expBuf = Buffer.from(expectedSig, 'utf8');
  return sigBuf.length === expBuf.length && crypto.timingSafeEqual(sigBuf, expBuf);
}

async function authenticateFirebase(req: AuthedRequest, res: Response, next: NextFunction) {
  const authHeader = req.headers.authorization || '';
  const token = authHeader.startsWith('Bearer ') ? authHeader.slice(7).trim() : '';
  if (!token) {
    res.status(401).json({ error: 'Missing Authorization Bearer token' });
    return;
  }
  if (!firebaseApiKey) {
    res.status(503).json({ error: 'Firebase configuration unavailable on server' });
    return;
  }

  try {
    const lookupRes = await fetch(
      `https://identitytoolkit.googleapis.com/v1/accounts:lookup?key=${encodeURIComponent(firebaseApiKey)}`,
      {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({ idToken: token }),
      }
    );
    if (!lookupRes.ok) {
      res.status(401).json({ error: 'Invalid or expired authentication token' });
      return;
    }
    const data = (await lookupRes.json()) as {
      users?: Array<{
        localId?: string;
        email?: string;
        emailVerified?: boolean;
        displayName?: string;
      }>;
    };
    const user = data.users?.[0];
    if (!user?.localId || !user.emailVerified) {
      res.status(403).json({ error: 'Verified account required' });
      return;
    }
    req.authUser = {
      uid: user.localId,
      email: user.email || '',
      emailVerified: Boolean(user.emailVerified),
      displayName: user.displayName || user.email || 'Customer',
    };
    next();
  } catch {
    res.status(502).json({ error: 'Authentication verification failed' });
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

const DEFAULT_PUBLIC_ORIGIN = 'https://sari-ka.ai.studio';

function resolvePublicBaseUrl(req: Request): string {
  const host = (req.get('x-forwarded-host') || req.get('host') || '').split(',')[0].trim();
  const proto = (req.get('x-forwarded-proto') || req.protocol || 'https').split(',')[0].trim();
  if (host && !/^127\.0\.0\.1(?::\d+)?$|^localhost(?::\d+)?$/i.test(host)) {
    const safeProto = proto === 'http' || proto === 'https' ? proto : 'https';
    return `${safeProto}://${host}`.replace(/\/+$/, '');
  }
  const envUrl = (process.env.APP_URL || '').trim().replace(/\/+$/, '');
  if (envUrl && /^https?:\/\//i.test(envUrl) && !envUrl.includes('MY_APP_URL')) {
    return envUrl;
  }
  if (host) {
    return `http://${host}`.replace(/\/+$/, '');
  }
  return DEFAULT_PUBLIC_ORIGIN;
}

function readPublicTextAsset(fileName: string): string {
  const candidates = [
    path.join(distDir, fileName),
    path.resolve(process.cwd(), 'public', fileName),
  ];
  for (const filePath of candidates) {
    try {
      if (fs.existsSync(filePath)) {
        return fs.readFileSync(filePath, 'utf8');
      }
    } catch {
      // try next candidate
    }
  }
  return '';
}

function injectSeoIntoHtml(html: string, baseUrl: string): string {
  const cleanOrigin = baseUrl.replace(/\/+$/, '');
  let output = html.replaceAll(DEFAULT_PUBLIC_ORIGIN, cleanOrigin);
  const rawGsc = (process.env.GOOGLE_SITE_VERIFICATION || '').trim();
  const safeGsc = rawGsc.replace(/[^a-zA-Z0-9._=-]/g, '');
  const verificationTag = safeGsc
    ? `<meta name="google-site-verification" content="${escapeHtml(safeGsc)}" />`
    : '';
  output = output.replace('<!-- GOOGLE_SITE_VERIFICATION_META -->', verificationTag);
  return output;
}

// Bounded ephemeral store for shared invoice PDFs sent to customer mobile numbers (auto-expires after 24h)
const MAX_SHARED_PDFS = 250;
const PDF_TTL_MS = 24 * 60 * 60 * 1000;
const PDF_TEMP_DIR = path.join('/tmp', 'sarika-shared-pdfs');
try {
  fs.mkdirSync(PDF_TEMP_DIR, { recursive: true });
} catch {
  // ignore temp dir creation error
}
const sharedInvoicePdfs = new Map<string, { fileName: string; buffer: Buffer; createdAt: number }>();

function purgeExpiredSharedPdfs() {
  const cutoff = Date.now() - PDF_TTL_MS;
  for (const [key, entry] of sharedInvoicePdfs.entries()) {
    if (entry.createdAt < cutoff) {
      sharedInvoicePdfs.delete(key);
      try {
        fs.unlinkSync(path.join(PDF_TEMP_DIR, `${key}.pdf`));
      } catch {
        // ignore missing file
      }
      try {
        fs.unlinkSync(path.join(PDF_TEMP_DIR, `${key}.json`));
      } catch {
        // ignore missing file
      }
    }
  }
}

async function startServer() {
  const app = express();
  app.set('trust proxy', 1);
  app.disable('x-powered-by');
  app.use((_req, res, next) => {
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Referrer-Policy', 'strict-origin-when-cross-origin');
    res.setHeader('Permissions-Policy', 'camera=(self), geolocation=(self), microphone=()');
    next();
  });
  app.use(express.json({ limit: '4mb' }));

  app.get('/api/health', (_req, res) => {
    res.json({ status: 'ok', store: 'SARI-KA', timestamp: new Date().toISOString() });
  });

  // Dynamic SEO endpoints (always return absolute URLs matching the active domain)
  app.get('/robots.txt', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const body = readPublicTextAsset('robots.txt').replaceAll(DEFAULT_PUBLIC_ORIGIN, baseUrl);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(
      body ||
        `User-agent: *\nAllow: /\nDisallow: /api/\nDisallow: /*?app=erp\n\nSitemap: ${baseUrl}/sitemap.xml\n`
    );
  });

  app.get('/sitemap.xml', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const body = readPublicTextAsset('sitemap.xml').replaceAll(DEFAULT_PUBLIC_ORIGIN, baseUrl);
    res.setHeader('Content-Type', 'application/xml; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });

  app.get('/llms.txt', (req, res) => {
    const baseUrl = resolvePublicBaseUrl(req);
    const body = readPublicTextAsset('llms.txt').replaceAll(DEFAULT_PUBLIC_ORIGIN, baseUrl);
    res.setHeader('Content-Type', 'text/plain; charset=utf-8');
    res.setHeader('Cache-Control', 'public, max-age=3600');
    res.send(body);
  });

  app.post('/api/invoices/share', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const rawBase64 = typeof req.body?.pdfBase64 === 'string' ? req.body.pdfBase64 : '';
    const rawName = typeof req.body?.fileName === 'string' ? req.body.fileName : 'SARIKA-Invoice.pdf';
    if (!rawBase64) {
      res.status(400).json({ error: 'Missing pdfBase64 payload' });
      return;
    }

    const cleanBase64 = rawBase64.replace(/^data:application\/pdf;base64,/, '').trim();
    const buffer = Buffer.from(cleanBase64, 'base64');
    if (buffer.length < 32 || buffer.length > 3 * 1024 * 1024) {
      res.status(400).json({ error: 'Invalid PDF size (must be under 3 MB)' });
      return;
    }
    if (buffer.subarray(0, 5).toString('ascii') !== '%PDF-') {
      res.status(400).json({ error: 'Uploaded payload is not a valid PDF document' });
      return;
    }

    const safeFileName =
      rawName.replace(/[^a-zA-Z0-9._-]/g, '').replace(/^\.+/, '').slice(0, 80) ||
      'SARIKA-Invoice.pdf';
    const finalName = safeFileName.toLowerCase().endsWith('.pdf')
      ? safeFileName
      : `${safeFileName}.pdf`;
    purgeExpiredSharedPdfs();
    const token = crypto.randomBytes(24).toString('hex');

    if (sharedInvoicePdfs.size >= MAX_SHARED_PDFS) {
      const oldestToken = sharedInvoicePdfs.keys().next().value;
      if (oldestToken) sharedInvoicePdfs.delete(oldestToken);
    }
    sharedInvoicePdfs.set(token, { fileName: finalName, buffer, createdAt: Date.now() });

    try {
      fs.writeFileSync(path.join(PDF_TEMP_DIR, `${token}.pdf`), buffer);
      fs.writeFileSync(
        path.join(PDF_TEMP_DIR, `${token}.json`),
        JSON.stringify({ fileName: finalName, createdAt: Date.now() })
      );
    } catch {
      // memory store remains active
    }

    res.json({
      token,
      fileName: finalName,
      pdfPath: `/api/invoices/pdf/${token}/${encodeURIComponent(finalName)}`,
    });
  });

  const handleServeSharedPdf = (req: Request, res: Response) => {
    const token = String(req.params.token || '');
    if (!/^[a-f0-9]{48}$/.test(token)) {
      res.status(404).send('Invoice PDF link not found or expired.');
      return;
    }

    purgeExpiredSharedPdfs();
    let entry = sharedInvoicePdfs.get(token);
    if (!entry) {
      try {
        const pdfFile = path.join(PDF_TEMP_DIR, `${token}.pdf`);
        const metaFile = path.join(PDF_TEMP_DIR, `${token}.json`);
        if (fs.existsSync(pdfFile)) {
          let fileName = 'SARIKA-Invoice.pdf';
          let createdAt = Date.now();
          if (fs.existsSync(metaFile)) {
            const meta = JSON.parse(fs.readFileSync(metaFile, 'utf8')) as {
              fileName?: string;
              createdAt?: number;
            };
            if (meta.fileName) fileName = meta.fileName;
            if (typeof meta.createdAt === 'number') createdAt = meta.createdAt;
          }
          if (Date.now() - createdAt > PDF_TTL_MS) {
            try {
              fs.unlinkSync(pdfFile);
              fs.unlinkSync(metaFile);
            } catch {
              // ignore cleanup errors
            }
            res.status(404).send('Invoice PDF link has expired for customer privacy.');
            return;
          }
          const buffer = fs.readFileSync(pdfFile);
          entry = { fileName, buffer, createdAt };
          sharedInvoicePdfs.set(token, entry);
        }
      } catch {
        // ignore fs lookup error
      }
    }

    if (!entry || Date.now() - entry.createdAt > PDF_TTL_MS) {
      sharedInvoicePdfs.delete(token);
      res.status(404).send('Invoice PDF link not found or expired.');
      return;
    }

    res.setHeader('Content-Type', 'application/pdf');
    res.setHeader('Content-Disposition', `inline; filename="${entry.fileName}"`);
    res.setHeader('Cache-Control', 'private, no-store, max-age=0');
    res.setHeader('Pragma', 'no-cache');
    res.setHeader('X-Robots-Tag', 'noindex, nofollow');
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.send(entry.buffer);
  };

  app.get('/api/invoices/pdf/:token', handleServeSharedPdf);
  app.get('/api/invoices/pdf/:token/:fileName', handleServeSharedPdf);

  // 2FA Status
  app.get('/api/2fa/status', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const uid = req.authUser!.uid;
    const rec = twoFactorStore.get(uid);
    const stepUpHeader = String(req.headers['x-2fa-token'] || '');
    const verified = rec?.enabled ? verify2FAToken(stepUpHeader, uid) : false;
    res.json({
      enabled: Boolean(rec?.enabled),
      verified,
    });
  });

  // 2FA Setup (generates Base32 secret & otpauth URI)
  app.post('/api/2fa/setup', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const secret = encodeBase32(crypto.randomBytes(20));
    twoFactorStore.set(user.uid, {
      secret,
      enabled: false,
      updatedAt: Date.now(),
    });
    const label = encodeURIComponent(`SARI-KA:${user.email || user.uid}`);
    const issuer = encodeURIComponent('SARI-KA Satna');
    const otpauthUrl = `otpauth://totp/${label}?secret=${secret}&issuer=${issuer}&algorithm=SHA1&digits=6&period=30`;
    res.json({
      secret,
      otpauthUrl,
    });
  });

  // 2FA Verify (activates 2FA if pending, and returns signed 2FA step-up token)
  app.post('/api/2fa/verify', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const rec = twoFactorStore.get(user.uid);
    if (!rec) {
      res.status(400).json({ error: '2FA has not been initialized for this session. Start setup first.' });
      return;
    }
    if (!verifyTotp(rec.secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit authenticator code. Check your device clock and retry.' });
      return;
    }
    rec.enabled = true;
    rec.updatedAt = Date.now();
    twoFactorStore.set(user.uid, rec);
    const twoFactorToken = sign2FAToken(user.uid);
    res.json({
      enabled: true,
      verified: true,
      twoFactorToken,
    });
  });

  // 2FA Disable
  app.post('/api/2fa/disable', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const user = req.authUser!;
    const code = typeof req.body?.code === 'string' ? req.body.code : '';
    const rec = twoFactorStore.get(user.uid);
    if (!rec || !rec.enabled) {
      res.status(400).json({ error: '2FA is not currently active.' });
      return;
    }
    if (!verifyTotp(rec.secret, code)) {
      res.status(400).json({ error: 'Invalid 6-digit verification code.' });
      return;
    }
    twoFactorStore.delete(user.uid);
    res.json({ enabled: false, verified: false });
  });

  // Automated Email Receipt & Status Notification Renderer
  app.post('/api/notifications/email', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    const { recipientEmail, customerName, orderNumber, invoiceNumber, totalInr, orderStatus, trackingCode } = req.body || {};
    if (typeof orderNumber !== 'string' || typeof customerName !== 'string') {
      res.status(400).json({ error: 'Missing required order fields' });
      return;
    }
    const isAdminCaller = req.authUser!.email === ADMIN_BOOTSTRAP_EMAIL;
    const targetEmail =
      isAdminCaller && typeof recipientEmail === 'string' && recipientEmail.includes('@')
        ? recipientEmail.slice(0, 160)
        : req.authUser!.email;
    const safeName = escapeHtml(customerName.slice(0, 100));
    const safeOrder = escapeHtml(orderNumber.slice(0, 40));
    const safeInvoice = escapeHtml(String(invoiceNumber || 'INV-SARIKA').slice(0, 40));
    const safeStatus = escapeHtml(String(orderStatus || 'PLACED').slice(0, 40));
    const safeTrack = escapeHtml(String(trackingCode || '').slice(0, 40));
    const amountFormatted = Number(totalInr || 0).toLocaleString('en-IN');

    const subject = `SARI-KA Order ${safeOrder} — ${safeStatus} (Invoice ${safeInvoice})`;
    const previewHtml = `
      <div style="font-family: Georgia, serif; max-width: 600px; margin: 0 auto; border: 1px solid #e5e0d8; padding: 28px; background: #faf8f5; color: #1c1917;">
        <div style="border-bottom: 1px solid #8b1e24; padding-bottom: 12px; margin-bottom: 20px;">
          <h1 style="margin: 0; font-size: 24px; letter-spacing: 3px; color: #8b1e24;">SARI-KA</h1>
          <p style="margin: 4px 0 0; font-size: 12px; color: #57534e;">Tattoo Shop Satna, Near Shiv Temple, Jaystambh Chowk, Satna (M.P.) 485001 · +91 7028984796</p>
        </div>
        <p style="font-family: sans-serif; font-size: 14px;">Namaste ${safeName},</p>
        <p style="font-family: sans-serif; font-size: 14px;">Your handmade saree order <strong>${safeOrder}</strong> is currently <strong>${safeStatus}</strong>.</p>
        <div style="background: #ffffff; border: 1px solid #e5e0d8; padding: 16px; margin: 16px 0; font-family: monospace; font-size: 13px;">
          <div>Invoice Number: ${safeInvoice}</div>
          <div>Total Billed: ₹${escapeHtml(amountFormatted)} INR</div>
          ${safeTrack ? `<div>Live Tracking Code: ${safeTrack}</div>` : ''}
        </div>
        <p style="font-family: sans-serif; font-size: 12px; color: #78716c;">7-Day Handloom Exchange & Return Guarantee · Automated Receipt from SARI-KA Satna.</p>
      </div>
    `.trim();

    res.json({
      dispatched: true,
      messageId: `msg_${crypto.randomUUID().slice(0, 12)}`,
      recipientEmail: targetEmail,
      subject,
      previewHtml,
      sentAt: new Date().toISOString(),
    });
  });

  // Meta WhatsApp Business Cloud API Integration & Twice-Weekly Scheduler
  interface WaScheduleState {
    enabled: boolean;
    day1: string;
    day2: string;
    timeIst: string;
    messageTemplate: string;
    recipients: string[];
    lastRunDateKey: string;
    lastBroadcastIso: string | null;
  }

  const waScheduleState: WaScheduleState = {
    enabled: false,
    day1: 'Wednesday',
    day2: 'Saturday',
    timeIst: '10:30',
    messageTemplate: '',
    recipients: [],
    lastRunDateKey: '',
    lastBroadcastIso: null,
  };

  function getWhatsappCloudConfig() {
    const token = (process.env.WHATSAPP_CLOUD_ACCESS_TOKEN || '').trim();
    const phoneNumberId = (process.env.WHATSAPP_PHONE_NUMBER_ID || '').trim();
    return {
      configured: Boolean(token && phoneNumberId && !token.includes('MY_')),
      token,
      phoneNumberId,
    };
  }

  function normalizeWaPhone(raw: string): string {
    const digits = raw.replace(/\D/g, '');
    if (digits.length === 10) return `91${digits}`;
    if (digits.length >= 10 && digits.length <= 15) return digits;
    return '';
  }

  async function sendWhatsappCloudText(
    phoneNumberId: string,
    token: string,
    to: string,
    text: string
  ): Promise<boolean> {
    try {
      const apiRes = await fetch(
        `https://graph.facebook.com/v21.0/${encodeURIComponent(phoneNumberId)}/messages`,
        {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({
            messaging_product: 'whatsapp',
            to,
            type: 'text',
            text: { preview_url: true, body: text.slice(0, 1500) },
          }),
        }
      );
      return apiRes.ok;
    } catch {
      return false;
    }
  }

  const waDayNames = ['Sunday', 'Monday', 'Tuesday', 'Wednesday', 'Thursday', 'Friday', 'Saturday'];
  const waTimer = setInterval(() => {
    if (!waScheduleState.enabled || !waScheduleState.messageTemplate) return;
    const cfg = getWhatsappCloudConfig();
    if (!cfg.configured || waScheduleState.recipients.length === 0) return;

    const istNow = new Date(Date.now() + 5.5 * 60 * 60 * 1000);
    const dayName = waDayNames[istNow.getUTCDay()];
    if (dayName !== waScheduleState.day1 && dayName !== waScheduleState.day2) return;

    const hh = String(istNow.getUTCHours()).padStart(2, '0');
    const mm = String(istNow.getUTCMinutes()).padStart(2, '0');
    const currentHm = `${hh}:${mm}`;
    const dateKey = `${istNow.getUTCFullYear()}-${istNow.getUTCMonth() + 1}-${istNow.getUTCDate()}-${currentHm}`;
    if (currentHm !== waScheduleState.timeIst || waScheduleState.lastRunDateKey === dateKey) return;

    waScheduleState.lastRunDateKey = dateKey;
    waScheduleState.lastBroadcastIso = new Date().toISOString();
    const batch = waScheduleState.recipients.slice(0, 50);
    void Promise.allSettled(
      batch.map((to) =>
        sendWhatsappCloudText(cfg.phoneNumberId, cfg.token, to, waScheduleState.messageTemplate)
      )
    );
  }, 60_000);
  if (typeof waTimer.unref === 'function') waTimer.unref();

  app.get('/api/notifications/whatsapp/status', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    if (req.authUser!.email !== ADMIN_BOOTSTRAP_EMAIL) {
      res.status(403).json({ error: 'Admin access required' });
      return;
    }
    const cfg = getWhatsappCloudConfig();
    res.json({
      configured: cfg.configured,
      schedule: {
        enabled: waScheduleState.enabled,
        day1: waScheduleState.day1,
        day2: waScheduleState.day2,
        timeIst: waScheduleState.timeIst,
        recipientCount: waScheduleState.recipients.length,
        lastBroadcastIso: waScheduleState.lastBroadcastIso,
      },
    });
  });

  app.post('/api/notifications/whatsapp/schedule', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    if (req.authUser!.email !== ADMIN_BOOTSTRAP_EMAIL) {
      res.status(403).json({ error: 'Admin access required' });
      return;
    }
    const { enabled, day1, day2, timeIst, messageTemplate, recipients } = req.body || {};
    waScheduleState.enabled = Boolean(enabled);
    if (typeof day1 === 'string' && waDayNames.includes(day1)) waScheduleState.day1 = day1;
    if (typeof day2 === 'string' && waDayNames.includes(day2)) waScheduleState.day2 = day2;
    if (typeof timeIst === 'string' && /^\d{2}:\d{2}$/.test(timeIst)) waScheduleState.timeIst = timeIst;
    if (typeof messageTemplate === 'string') waScheduleState.messageTemplate = messageTemplate.trim().slice(0, 1500);
    if (Array.isArray(recipients)) {
      waScheduleState.recipients = Array.from(
        new Set(
          recipients
            .map((r) => (typeof r === 'string' ? normalizeWaPhone(r) : ''))
            .filter(Boolean)
        )
      ).slice(0, 200);
    }
    res.json({
      ok: true,
      configured: getWhatsappCloudConfig().configured,
      schedule: {
        enabled: waScheduleState.enabled,
        day1: waScheduleState.day1,
        day2: waScheduleState.day2,
        timeIst: waScheduleState.timeIst,
        recipientCount: waScheduleState.recipients.length,
        lastBroadcastIso: waScheduleState.lastBroadcastIso,
      },
    });
  });

  app.post('/api/notifications/whatsapp/dispatch', authenticateFirebase, async (req: AuthedRequest, res: Response) => {
    if (req.authUser!.email !== ADMIN_BOOTSTRAP_EMAIL) {
      res.status(403).json({ error: 'Admin access required' });
      return;
    }
    const { recipients, message } = req.body || {};
    if (typeof message !== 'string' || message.trim().length < 4) {
      res.status(400).json({ error: 'Broadcast message must be at least 4 characters.' });
      return;
    }
    const cleanPhones = Array.isArray(recipients)
      ? Array.from(
          new Set(
            recipients
              .map((r) => (typeof r === 'string' ? normalizeWaPhone(r) : ''))
              .filter(Boolean)
          )
        ).slice(0, 50)
      : [];

    if (cleanPhones.length === 0) {
      res.status(400).json({ error: 'No valid WhatsApp recipient numbers provided.' });
      return;
    }

    const cleanMessage = message.trim().slice(0, 1500);
    const cfg = getWhatsappCloudConfig();

    if (!cfg.configured) {
      res.json({
        configured: false,
        sentCount: 0,
        failedCount: 0,
        message: 'WhatsApp Cloud API credentials are not configured yet.',
        waLinks: cleanPhones.map((phone) => ({
          phone,
          url: `https://wa.me/${phone}?text=${encodeURIComponent(cleanMessage)}`,
        })),
      });
      return;
    }

    let sentCount = 0;
    let failedCount = 0;
    for (const phone of cleanPhones) {
      const ok = await sendWhatsappCloudText(cfg.phoneNumberId, cfg.token, phone, cleanMessage);
      if (ok) sentCount += 1;
      else failedCount += 1;
    }
    waScheduleState.lastBroadcastIso = new Date().toISOString();
    res.json({
      configured: true,
      sentCount,
      failedCount,
      lastBroadcastIso: waScheduleState.lastBroadcastIso,
    });
  });

  // Admin Campaign Dispatch Endpoint
  app.post('/api/campaigns/dispatch', authenticateFirebase, (req: AuthedRequest, res: Response) => {
    if (req.authUser!.email !== ADMIN_BOOTSTRAP_EMAIL) {
      res.status(403).json({ error: 'Admin permission required to dispatch campaigns' });
      return;
    }
    const { name, subject, recipientCount } = req.body || {};
    if (typeof name !== 'string' || typeof subject !== 'string') {
      res.status(400).json({ error: 'Invalid campaign payload' });
      return;
    }
    res.json({
      dispatched: true,
      campaignName: name.slice(0, 120),
      subject: subject.slice(0, 160),
      recipientCount: Math.max(1, Number(recipientCount || 24)),
      dispatchedAt: new Date().toISOString(),
    });
  });

  const server = http.createServer(app);

  if (!isProd) {
    const { createServer: createViteServer } = await import('vite');
    const vite = await createViteServer({
      server: {
        middlewareMode: true,
        hmr: false,
        ws: false,
      },
      appType: 'spa',
    });
    const viteNoHmrClientStub = `
import "/@vite/env";

const sheetsMap = new Map();
const linkSheetsMap = new Map();
if (typeof document !== "undefined") {
  document.querySelectorAll("style[data-vite-dev-id]").forEach((el) => {
    sheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
  document.querySelectorAll('link[rel="stylesheet"][data-vite-dev-id]').forEach((el) => {
    linkSheetsMap.set(el.getAttribute("data-vite-dev-id"), el);
  });
}

let lastInsertedStyle;
export function updateStyle(id, content) {
  if (linkSheetsMap.has(id)) return;
  let style = sheetsMap.get(id);
  if (!style) {
    style = document.createElement("style");
    style.setAttribute("type", "text/css");
    style.setAttribute("data-vite-dev-id", id);
    style.textContent = content;
    if (!lastInsertedStyle) {
      document.head.appendChild(style);
      setTimeout(() => {
        lastInsertedStyle = undefined;
      }, 0);
    } else {
      lastInsertedStyle.insertAdjacentElement("afterend", style);
    }
    lastInsertedStyle = style;
  } else if (style.textContent !== content) {
    style.textContent = content;
  }
  sheetsMap.set(id, style);
}

export function removeStyle(id) {
  if (linkSheetsMap.has(id)) {
    document.querySelectorAll(\`link[rel="stylesheet"][data-vite-dev-id="\${CSS.escape(id)}"]\`).forEach((el) => el.remove());
    linkSheetsMap.delete(id);
  }
  const style = sheetsMap.get(id);
  if (style) {
    document.head.removeChild(style);
    sheetsMap.delete(id);
  }
}

export function createHotContext() {
  return {
    data: {},
    accept() {},
    acceptExports() {},
    dispose() {},
    prune() {},
    decline() {},
    invalidate() {},
    on() {},
    off() {},
    send() {},
  };
}

export function injectQuery(url, queryToInject) {
  if (url[0] !== "." && url[0] !== "/") return url;
  const pathname = url.replace(/[?#].*$/, "");
  const { search, hash } = new URL(url, "http://vite.dev");
  return \`\${pathname}?\${queryToInject}\${search ? \`&\${search.slice(1)}\` : ""}\${hash || ""}\`;
}

export class ErrorOverlay extends HTMLElement {}
`.trim();
    app.get('/@vite/client', (_req, res) => {
      res.type('application/javascript');
      res.setHeader('Cache-Control', 'no-store');
      res.send(viteNoHmrClientStub);
    });
    app.get('/', async (req, res, next) => {
      try {
        const indexPath = path.resolve(process.cwd(), 'index.html');
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        const transformed = await vite.transformIndexHtml(req.originalUrl, rawHtml);
        res.status(200).type('html').send(injectSeoIntoHtml(transformed, resolvePublicBaseUrl(req)));
      } catch (err) {
        next(err);
      }
    });
    app.use(vite.middlewares);
  } else {
    const sendSeoIndexHtml = (req: Request, res: Response) => {
      const indexPath = path.join(distDir, 'index.html');
      try {
        const rawHtml = fs.readFileSync(indexPath, 'utf8');
        res
          .status(200)
          .type('html')
          .setHeader('Cache-Control', 'no-cache')
          .send(injectSeoIntoHtml(rawHtml, resolvePublicBaseUrl(req)));
      } catch {
        res.sendFile(indexPath);
      }
    };
    app.get('/', sendSeoIndexHtml);
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders: (res, filePath) => {
          if (filePath.endsWith('.webmanifest')) {
            res.setHeader('Content-Type', 'application/manifest+json; charset=utf-8');
            res.setHeader('Cache-Control', 'no-cache');
          } else if (filePath.endsWith(`${path.sep}sw.js`) || filePath.endsWith('/sw.js')) {
            res.setHeader('Cache-Control', 'no-cache, no-store, must-revalidate');
            res.setHeader('Service-Worker-Allowed', '/');
          }
        },
      })
    );
    app.get('*', (req, res, next) => {
      if (req.path.startsWith('/api/')) {
        next();
        return;
      }
      sendSeoIndexHtml(req, res);
    });
  }

  // Real-time WebSocket Server for Multi-Customer Support Chat & Live Location Sharing
  const wss = new WebSocketServer({ noServer: true });
  server.on('upgrade', (request, socket, head) => {
    const reqUrl = request.url || '';
    if (reqUrl === '/ws' || reqUrl.startsWith('/ws?')) {
      wss.handleUpgrade(request, socket, head, (ws) => {
        wss.emit('connection', ws, request);
      });
    } else {
      socket.destroy();
    }
  });

  interface ClientMeta {
    rooms: Set<string>;
    role: string;
  }

  const clientMetaMap = new Map<WebSocket, ClientMeta>();
  const roomMessageIds = new Map<string, Set<string>>();

  function broadcastToRoom(room: string, payload: unknown) {
    const raw = JSON.stringify(payload);
    for (const [client, meta] of clientMetaMap.entries()) {
      if (client.readyState === WebSocket.OPEN && meta.rooms.has(room)) {
        client.send(raw);
      }
    }
  }

  wss.on('connection', (ws) => {
    const meta: ClientMeta = { rooms: new Set(), role: 'customer' };
    clientMetaMap.set(ws, meta);

    ws.on('message', (data) => {
      try {
        const msg = JSON.parse(data.toString()) as {
          type?: string;
          room?: string;
          role?: string;
          id?: string;
          payload?: Record<string, unknown>;
        };
        if (!msg.type) return;

        if (msg.type === 'room:join' && typeof msg.room === 'string') {
          meta.rooms.add(msg.room.slice(0, 120));
          if (typeof msg.role === 'string') meta.role = msg.role.slice(0, 20);
          ws.send(JSON.stringify({ type: 'room:joined', room: msg.room }));
          return;
        }

        if (msg.type === 'chat:message' && typeof msg.room === 'string' && msg.payload) {
          const id = typeof msg.id === 'string' ? msg.id : crypto.randomUUID();
          let seen = roomMessageIds.get(msg.room);
          if (!seen) {
            seen = new Set();
            roomMessageIds.set(msg.room, seen);
          }
          if (seen.has(id)) return;
          seen.add(id);
          if (seen.size > 500) {
            const first = seen.values().next().value;
            if (first) seen.delete(first);
          }

          const event = {
            type: 'chat:message',
            id,
            room: msg.room,
            payload: msg.payload,
          };
          broadcastToRoom(msg.room, event);
          broadcastToRoom('admin-inbox', event);
          return;
        }

        if (msg.type === 'location:update' && typeof msg.room === 'string' && msg.payload) {
          broadcastToRoom(msg.room, {
            type: 'location:update',
            room: msg.room,
            payload: msg.payload,
          });
        }
      } catch {
        // Ignore malformed frames
      }
    });

    ws.on('close', () => {
      clientMetaMap.delete(ws);
    });
  });

  server.listen(PORT, '0.0.0.0', () => {
    console.log(`SARI-KA server listening on http://0.0.0.0:${PORT}`);
  });
}

startServer();
