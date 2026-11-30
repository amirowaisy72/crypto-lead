'use strict';
/**
 * StockEdge: stock-market lead-generation website.
 *
 * Plain Node.js + Express, no build step.
 *   npm install && npm start        (PORT env, default 3000)
 *
 * Public pages:  /  /about  /services  /contact  /privacy  /terms  /apply
 * Public API:    POST /api/apply   (lead capture -> round-robin assign
 *                                   -> Telegram group alert with mention)
 * Admin:         /admin (password login, signed session cookie)
 *                Dashboard, Leads (with private notes), Sales Persons
 *                (CRUD + round-robin order), Configurations (site name,
 *                Telegram bot/group, apply-form style, setup guideline).
 *
 * Data lives in lib/store.js: Upstash Redis when KV_REST_API_URL /
 * KV_REST_API_TOKEN are set (live cloud mode), else local JSON files.
 */
const fs = require('fs');
const path = require('path');
const crypto = require('crypto');
const express = require('express');
const store = require('./lib/store');

/* ------------------------------------------------------------------ env */
function loadDotEnv() {
  const file = path.join(__dirname, '.env');
  if (!fs.existsSync(file)) return;
  for (const line of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const m = line.match(/^\s*([A-Za-z_][A-Za-z0-9_]*)\s*=\s*(.*)\s*$/);
    if (m && process.env[m[1]] === undefined) process.env[m[1]] = m[2];
  }
}
loadDotEnv();

const PORT = Number(process.env.PORT) || 3000;
const ADMIN_PASSWORD = process.env.ADMIN_PASSWORD || 'admin123';

/* --------------------------------------------------------------- config */
const DEFAULT_CONFIG = {
  siteName: 'StockEdge',
  telegramEnabled: false,
  telegramBotToken: '',
  telegramChatId: '',
  formStyle: 'single', // 'single' | 'steps'
  whatsappChatNumber: '',
};

async function getConfig() {
  const saved = await store.get('config', {});
  return { ...DEFAULT_CONFIG, ...(saved && typeof saved === 'object' ? saved : {}) };
}

/* ------------------------------------------------------- session secret */
/* The signing secret resolves in this order: the SESSION_SECRET env var,
 * a secret saved in the shared store (meta.sessionSecret, which works on
 * Vercel once the database is connected), then a file next to the local
 * data files. When none exists, one is generated and saved to the store
 * and the local file, best effort. Auth flows await sessionSecretReady so
 * the resolved secret is always the shared one. */
let sessionSecretValue = process.env.SESSION_SECRET || null;
const PROCESS_FALLBACK_SECRET = crypto.randomBytes(32).toString('hex');

async function initSessionSecret() {
  if (sessionSecretValue) return;
  try {
    const meta = await store.get('meta', {});
    if (meta && typeof meta.sessionSecret === 'string' && meta.sessionSecret) {
      sessionSecretValue = meta.sessionSecret;
      return;
    }
  } catch { /* store not ready: fall through */ }
  const file = path.join(store.DATA_DIR, '.session-secret');
  try {
    const fromFile = fs.readFileSync(file, 'utf8').trim();
    if (fromFile) sessionSecretValue = fromFile;
  } catch { /* no file yet: generate below */ }
  if (!sessionSecretValue) sessionSecretValue = crypto.randomBytes(32).toString('hex');
  try { fs.writeFileSync(file, sessionSecretValue, { mode: 0o600 }); } catch { /* read-only fs */ }
  try {
    const meta = await store.get('meta', {});
    if (!meta.sessionSecret) await store.set('meta', { ...meta, sessionSecret: sessionSecretValue });
  } catch { /* store unavailable: this process keeps its secret */ }
}
const sessionSecretReady = initSessionSecret();

function currentSecret() {
  return sessionSecretValue || PROCESS_FALLBACK_SECRET;
}
const SESSION_COOKIE = 'sel_admin';
const SESSION_TTL_MS = 8 * 60 * 60 * 1000; // 8 hours

function signSession() {
  const payload = Buffer.from(JSON.stringify({ exp: Date.now() + SESSION_TTL_MS })).toString('base64url');
  const sig = crypto.createHmac('sha256', currentSecret()).update(payload).digest('base64url');
  return `${payload}.${sig}`;
}

function validSession(token) {
  if (!token || typeof token !== 'string') return false;
  const [payload, sig] = token.split('.');
  if (!payload || !sig) return false;
  const expected = crypto.createHmac('sha256', currentSecret()).update(payload).digest('base64url');
  const a = Buffer.from(sig);
  const b = Buffer.from(expected);
  if (a.length !== b.length || !crypto.timingSafeEqual(a, b)) return false;
  try {
    return JSON.parse(Buffer.from(payload, 'base64url').toString('utf8')).exp > Date.now();
  } catch {
    return false;
  }
}

function parseCookies(req) {
  const out = {};
  for (const part of (req.headers.cookie || '').split(';')) {
    const i = part.indexOf('=');
    if (i > 0) out[part.slice(0, i).trim()] = decodeURIComponent(part.slice(i + 1).trim());
  }
  return out;
}

function isAuthed(req) {
  return validSession(parseCookies(req)[SESSION_COOKIE]);
}

async function requireAuth(req, res, next) {
  try {
    await sessionSecretReady;
    if (isAuthed(req)) return next();
  } catch { /* fall through to the 401 below */ }
  return res.status(401).json({ ok: false, error: 'Not signed in.' });
}

/* --------------------------------------------------------- login guard */
const loginAttempts = new Map(); // ip -> { fails, lockedUntil }
const MAX_FAILS = 5;
const LOCK_MS = 15 * 60 * 1000;

function loginLocked(ip) {
  const rec = loginAttempts.get(ip);
  return rec && rec.lockedUntil > Date.now();
}

function noteLoginFail(ip) {
  const rec = loginAttempts.get(ip) || { fails: 0, lockedUntil: 0 };
  rec.fails += 1;
  if (rec.fails >= MAX_FAILS) {
    rec.lockedUntil = Date.now() + LOCK_MS;
    rec.fails = 0;
  }
  loginAttempts.set(ip, rec);
}

function passwordMatches(candidate) {
  const a = crypto.createHash('sha256').update(String(candidate || '')).digest();
  const b = crypto.createHash('sha256').update(ADMIN_PASSWORD).digest();
  return crypto.timingSafeEqual(a, b);
}

/* -------------------------------------------------------------- helpers */
function esc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&#39;');
}

/** Escape a value for Telegram's HTML parse mode. */
function tgEsc(s) {
  return String(s === null || s === undefined ? '' : s)
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

function normalisePhone(raw) {
  if (!raw) return null;
  let p = String(raw).replace(/[\s\-()]/g, '');
  if (/^[6-9]\d{9}$/.test(p)) p = '+91' + p;                   // 9876543210
  else if (/^0[6-9]\d{9}$/.test(p)) p = '+91' + p.slice(1);    // 09876543210
  else if (/^91[6-9]\d{9}$/.test(p)) p = '+' + p;              // 919876543210
  if (/^\+91[6-9]\d{9}$/.test(p)) return p;                    // +919876543210
  if (/^\+\d{10,15}$/.test(p)) return p;                       // other intl.
  return null;
}

const EMAIL_RE = /^[^\s@]+@[^\s@]+\.[^\s@]{2,}$/;

/* ------------------------------------------- application fingerprint */
/** Client IP: first x-forwarded-for entry, else the socket address. */
function clientIp(req) {
  const xff = String(req.headers['x-forwarded-for'] || '').split(',')[0].trim();
  let ip = xff || (req.socket && req.socket.remoteAddress) || '';
  if (ip.startsWith('::ffff:')) ip = ip.slice('::ffff:'.length);
  return ip;
}

function isPrivateIp(ip) {
  if (!ip) return true;
  if (ip === '::1' || ip === 'localhost') return true;
  if (ip.startsWith('127.') || ip.startsWith('10.') || ip.startsWith('192.168.')) return true;
  const m = ip.match(/^172\.(\d+)\./);
  return Boolean(m && Number(m[1]) >= 16 && Number(m[1]) <= 31);
}

/** Friendly device string from a User-Agent header (hand-written, no libs). */
function parseDevice(ua) {
  const s = String(ua || '');
  if (!s) return 'Unknown device';
  let browser = '';
  if (/SamsungBrowser\//.test(s)) browser = 'Samsung Internet';
  else if (/Edg(A|iOS)?\//.test(s)) browser = 'Edge';
  else if (/OPR\/|Opera/.test(s)) browser = 'Opera';
  else if (/Firefox\/|FxiOS\//.test(s)) browser = 'Firefox';
  else if (/Chrome\/|CriOS\//.test(s)) browser = 'Chrome';
  else if (/Safari\//.test(s)) browser = 'Safari';
  let device = '';
  if (/iPhone/.test(s)) device = 'iPhone';
  else if (/iPad/.test(s)) device = 'iPad';
  else if (/Android/.test(s)) device = /Mobile/.test(s) ? 'Android phone' : 'Android tablet';
  else if (/Windows/.test(s)) device = 'Windows PC';
  else if (/Macintosh|Mac OS X/.test(s)) device = 'Mac';
  else if (/Linux/.test(s)) device = 'Linux PC';
  else if (/Tablet/.test(s)) device = 'Tablet';
  else if (/Mobile/.test(s)) device = 'Mobile';
  if (device && browser) return device + ' · ' + browser;
  return device || browser || 'Unknown device';
}

/* IP geolocation + proxy flag via the free ip-api.com service. Results
 * are cached per IP for the life of the process, private addresses are
 * never sent out, and any failure degrades to Unknown / null. The lookup
 * must never block or fail an application submission. */
const ipGeoCache = new Map();

async function lookupIpGeo(ip) {
  if (isPrivateIp(ip)) return { location: 'Local network', vpn: null };
  if (ipGeoCache.has(ip)) return ipGeoCache.get(ip);
  let result = { location: 'Unknown', vpn: null };
  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 2500);
    const resp = await fetch(
      'http://ip-api.com/json/' + encodeURIComponent(ip) +
        '?fields=status,country,regionName,city,proxy,hosting',
      { signal: controller.signal }
    );
    clearTimeout(timer);
    const data = await resp.json().catch(() => null);
    if (data && data.status === 'success') {
      const parts = [data.city, data.regionName, data.country].filter(Boolean);
      result = {
        location: parts.length ? parts.join(', ') : 'Unknown',
        vpn: data.proxy === true,
      };
    }
  } catch {
    // Timeout or network failure: keep Unknown / null.
  }
  ipGeoCache.set(ip, result);
  return result;
}

/** Duplicate-comparison key for a phone number. Indian numbers reduce
 * to their last 10 digits, so the "+91..." and bare forms collide; other
 * international numbers keep their full digit string, so they can never
 * collide with an Indian number. */
function phoneKey(raw) {
  const digits = String(raw || '').replace(/\D/g, '');
  if (digits.length === 12 && digits.startsWith('91')) return digits.slice(-10);
  if (digits.length === 10) return digits;
  return digits;
}

/* --------------------------------------------------------------- layout */
const VIEWS = path.join(__dirname, 'views');

const TICKER_ITEMS = [
  ['NIFTY 50', '26,178.70', '+0.62%'],
  ['SENSEX', '85,762.40', '+0.58%'],
  ['RELIANCE', '2,986.15', '+1.24%'],
  ['TCS', '3,142.60', '-0.38%'],
  ['HDFCBANK', '984.35', '+0.87%'],
  ['INFY', '1,548.90', '+1.63%'],
  ['SBIN', '952.75', '-0.52%'],
  ['TATAMOTORS', '712.40', '+2.08%'],
  ['ICICIBANK', '1,382.20', '+0.44%'],
  ['BHARTIARTL', '1,924.55', '+0.91%'],
  ['ITC', '418.65', '-0.27%'],
  ['TATASTEEL', '168.45', '+1.37%'],
];

function tickerStrip() {
  const items = TICKER_ITEMS.map(([sym, price, chg]) => {
    const up = !chg.startsWith('-');
    return `<span class="tick"><b>${sym}</b> ${price} <i class="${up ? 'up' : 'down'}">${up ? '▲' : '▼'} ${chg.replace('-', '')}</i></span>`;
  }).join('');
  return `<div class="ticker" aria-hidden="true"><div class="ticker-track">${items}${items}</div></div>`;
}

function navLink(href, label, active, i18nKey) {
  return `<a href="${href}"${active === href ? ' class="active"' : ''} data-i18n="${i18nKey}">${label}</a>`;
}

/** Absolute base URL for the current request (proxy aware). */
function baseUrlFor(req) {
  if (!req) return '';
  const proto = String(req.headers['x-forwarded-proto'] || req.protocol || 'http').split(',')[0].trim();
  const host = req.headers['x-forwarded-host'] || req.headers.host || '';
  return host ? `${proto}://${host}` : '';
}

/** Digits for a wa.me link, or '' when the saved number is not usable. */
function waChatDigits(raw) {
  let d = String(raw || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(d)) d = '91' + d;               // bare Indian mobile
  else if (/^0[6-9]\d{9}$/.test(d)) d = '91' + d.slice(1);
  return d.length >= 10 && d.length <= 15 ? d : '';
}

const WHATSAPP_GLYPH = '<svg viewBox="0 0 24 24" aria-hidden="true"><path d="M17.472 14.382c-.297-.149-1.758-.867-2.03-.967-.273-.099-.471-.148-.67.15-.197.297-.767.966-.94 1.164-.173.199-.347.223-.644.075-.297-.15-1.255-.463-2.39-1.475-.883-.788-1.48-1.761-1.653-2.059-.173-.297-.018-.458.13-.606.134-.133.298-.347.446-.52.149-.174.198-.298.298-.497.099-.198.05-.371-.025-.52-.075-.149-.669-1.612-.916-2.207-.242-.579-.487-.5-.669-.51-.173-.008-.371-.01-.57-.01-.198 0-.52.074-.792.372-.272.297-1.04 1.016-1.04 2.479 0 1.462 1.065 2.875 1.213 3.074.149.198 2.096 3.2 5.077 4.487.709.306 1.262.489 1.694.625.712.227 1.36.195 1.871.118.571-.085 1.758-.719 2.006-1.413.248-.694.248-1.289.173-1.413-.074-.124-.272-.198-.57-.347m-5.421 7.403h-.004a9.87 9.87 0 01-5.031-1.378l-.361-.214-3.741.982.998-3.648-.235-.374a9.86 9.86 0 01-1.51-5.26c.001-5.45 4.436-9.884 9.888-9.884 2.64 0 5.122 1.03 6.988 2.898a9.825 9.825 0 012.893 6.994c-.003 5.45-4.437 9.884-9.885 9.884m8.413-18.297A11.815 11.815 0 0012.05 0C5.495 0 .16 5.335.157 11.892c0 2.096.547 4.142 1.588 5.945L.057 24l6.305-1.654a11.882 11.882 0 005.683 1.448h.005c6.554 0 11.89-5.335 11.893-11.893a11.821 11.821 0 00-3.48-8.413Z"/></svg>';

function layout({ title, description, active, content, siteName, bodyClass = '', baseUrl = '', whatsappChatNumber = '' }) {
  const name = esc(siteName || DEFAULT_CONFIG.siteName);
  const initial = esc((siteName || 'S').trim().charAt(0).toUpperCase() || 'S');
  const pageTitle = `${esc(title)} | ${name}`;
  const ogImage = `${baseUrl}/img/og-image.png`;
  const waDigits = waChatDigits(whatsappChatNumber);
  const waText = encodeURIComponent(`Hi, I want to know more about ${siteName || DEFAULT_CONFIG.siteName}.`);
  const waButton = waDigits
    ? `\n<a class="wa-float" href="https://wa.me/${waDigits}?text=${waText}" target="_blank" rel="noopener" aria-label="Chat on WhatsApp">${WHATSAPP_GLYPH}</a>`
    : '';
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${pageTitle}</title>
<meta name="description" content="${esc(description)}">
<meta property="og:title" content="${pageTitle}">
<meta property="og:description" content="${esc(description)}">
<meta property="og:type" content="website">
<meta property="og:image" content="${esc(ogImage)}">
<meta name="twitter:card" content="summary_large_image">
<meta name="twitter:title" content="${pageTitle}">
<meta name="twitter:description" content="${esc(description)}">
<meta name="twitter:image" content="${esc(ogImage)}">
<link rel="manifest" href="/manifest.webmanifest">
<meta name="theme-color" content="#101a2e">
<link rel="apple-touch-icon" href="/img/apple-touch-icon.png">
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<script>(function(){var t='dark';try{t=localStorage.getItem('stockedge-theme')||'dark';}catch(e){}if(t!=='light'){t='dark';}document.documentElement.setAttribute('data-theme',t);document.documentElement.classList.add('reveal-on');})();</script>
<link rel="stylesheet" href="/css/style.css?v=11">
<link rel="icon" type="image/svg+xml" href="/img/favicon.svg">
</head>
<body class="${bodyClass}">
${tickerStrip()}
<header class="site-header" id="siteHeader">
  <div class="container header-inner">
    <a class="brand" href="/" aria-label="${name} - home">
      <img class="brand-icon" src="/img/logo-icon.svg" alt="" width="46" height="38">
      <span class="brand-text">${name}<em data-i18n="layout.tagline">Invest Smarter</em></span>
    </a>
    <button class="nav-toggle" id="navToggle" aria-label="Open menu" aria-expanded="false">
      <span></span><span></span><span></span>
    </button>
    <nav class="main-nav" id="mainNav">
      ${navLink('/', 'Home', active, 'nav.home')}
      ${navLink('/about', 'About', active, 'nav.about')}
      ${navLink('/services', 'Services', active, 'nav.services')}
      ${navLink('/contact', 'Contact', active, 'nav.contact')}
      <a class="nav-cta" href="/apply" data-i18n="cta.apply">Apply Now</a>
    </nav>
    <button class="theme-toggle" id="themeToggle" type="button" aria-label="Switch to light theme">
      <svg class="ic-sun" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" aria-hidden="true"><circle cx="12" cy="12" r="4"></circle><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M6.34 17.66l-1.41 1.41M19.07 4.93l-1.41 1.41"></path></svg>
      <svg class="ic-moon" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><path d="M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z"></path></svg>
    </button>
    <button class="lang-toggle" id="langToggle" type="button" aria-label="Change language">
      <span class="lang-opt active" data-lang-opt="en">EN</span><span class="lang-sep">|</span><span class="lang-opt" data-lang-opt="hi">हिंदी</span>
    </button>
  </div>
</header>
<main>
${content}
</main>
<footer class="site-footer">
  <div class="container footer-grid">
    <div class="footer-col footer-brand">
      <a class="brand" href="/">
        <img class="brand-icon" src="/img/logo-icon.svg" alt="" width="46" height="38">
        <span class="brand-text">${name}<em data-i18n="layout.tagline">Invest Smarter</em></span>
      </a>
      <p data-i18n="footer.about">India's friendly gateway to the stock market, with research-backed guidance, a trading account in minutes, and a real human advisor for every investor.</p>
      <p class="footer-note" data-i18n="footer.risk">Investments are subject to market risk. Past performance is not a guarantee of future returns.</p>
    </div>
    <div class="footer-col">
      <h4 data-i18n="footer.explore">Explore</h4>
      <a href="/" data-i18n="nav.home">Home</a>
      <a href="/about" data-i18n="footer.aboutUs">About Us</a>
      <a href="/services" data-i18n="nav.services">Services</a>
      <a href="/contact" data-i18n="nav.contact">Contact</a>
      <a href="/apply" data-i18n="cta.apply">Apply Now</a>
    </div>
    <div class="footer-col">
      <h4 data-i18n="footer.servicesH">Services</h4>
      <a href="/services#account" data-i18n="footer.svc.account">Trading Account</a>
      <a href="/services#advisory" data-i18n="footer.svc.advisory">Investment Advisory</a>
      <a href="/services#portfolio" data-i18n="footer.svc.portfolio">Portfolio Management</a>
      <a href="/services#research" data-i18n="footer.svc.research">Research &amp; Signals</a>
    </div>
    <div class="footer-col">
      <h4 data-i18n="footer.legal">Legal</h4>
      <a href="/privacy" data-i18n="footer.privacy">Privacy Policy</a>
      <a href="/terms" data-i18n="footer.terms">Terms &amp; Conditions</a>
      <p class="footer-note" data-i18n="footer.legalNote">Your details are only used to contact you about our services. Never sold, never spammed.</p>
    </div>
  </div>
  <div class="footer-bottom">
    <div class="container footer-bottom-inner">
      <span>© <span id="year">2026</span> ${name}. <span data-i18n="footer.rights">All rights reserved.</span></span>
      <span class="footer-bottom-reg" data-i18n="footer.reg">STOCK MARKET INVESTING SERVICES · INDIA</span>
    </div>
  </div>
</footer>${waButton}
<script src="/js/ui.js?v=1"></script>
<script src="/js/i18n.js?v=2"></script>
<script src="/js/main.js?v=6"></script>
</body>
</html>`;
}

async function view(req, res, file, opts) {
  const content = fs.readFileSync(path.join(VIEWS, file), 'utf8');
  res.type('html').send(layout({ ...opts, content, baseUrl: baseUrlFor(req) }));
}

/* --------------------------------------------------------- apply form */
const AMOUNT_RANGES = [
  'Under ₹100,000',
  '₹100,000 - ₹500,000',
  '₹500,000 - ₹1,000,000',
  '₹1,000,000 - ₹5,000,000',
  'Above ₹5,000,000',
];
const EXPERIENCE_LEVELS = ['Beginner', 'Some experience', 'Experienced'];
const INTERESTS = [
  'Stock Trading Account',
  'Investment Advisory',
  'Portfolio Management',
  'Research & Signals',
  'Mutual Funds',
  'Not sure yet, guide me',
];

function fieldHtml(kind, name, label, opts = {}) {
  const req = opts.required ? ' required' : '';
  const reqMark = opts.required ? ' <span class="req">*</span>' : '';
  const labelKey = opts.i18n ? ` data-i18n="${opts.i18n}"` : '';
  const phKey = opts.i18nPh ? ` data-i18n-ph="${opts.i18nPh}"` : '';
  if (kind === 'select') {
    const options = ['<option value="" data-i18n="apply.select">Select…</option>']
      .concat(opts.options.map((o, i) => {
        const ok = opts.optionKeys && opts.optionKeys[i] ? ` data-i18n="${opts.optionKeys[i]}"` : '';
        return `<option value="${esc(o)}"${ok}>${esc(o)}</option>`;
      }))
      .join('');
    return `<div class="field"><label for="f_${name}"><span${labelKey}>${label}</span>${reqMark}</label><select id="f_${name}" name="${name}"${req}>${options}</select></div>`;
  }
  if (kind === 'textarea') {
    return `<div class="field field-wide"><label for="f_${name}"><span${labelKey}>${label}</span>${reqMark}</label><textarea id="f_${name}" name="${name}" rows="3" placeholder="${esc(opts.placeholder || '')}"${phKey}></textarea></div>`;
  }
  if (name === 'phone') {
    return `<div class="field"><label for="f_${name}"><span${labelKey}>${label}</span>${reqMark}</label><div class="phone-field"><img class="phone-flag" src="https://flagcdn.com/w80/in.png" alt="" width="24" onerror="this.style.display='none'"><span class="phone-code">+91</span><input id="f_${name}" name="${name}" type="${opts.type || 'tel'}" placeholder="${esc(opts.placeholder || '')}"${phKey}${opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : ''}${req}></div><p class="field-error" id="phoneError" hidden></p></div>`;
  }
  return `<div class="field"><label for="f_${name}"><span${labelKey}>${label}</span>${reqMark}</label><input id="f_${name}" name="${name}" type="${opts.type || 'text'}" placeholder="${esc(opts.placeholder || '')}"${phKey}${opts.autocomplete ? ` autocomplete="${opts.autocomplete}"` : ''}${req}></div>`;
}

const STEP1_FIELDS = () => [
  fieldHtml('input', 'fullName', 'Full name', { required: true, placeholder: 'e.g. Rahul Sharma', autocomplete: 'name', i18n: 'apply.f.fullName', i18nPh: 'apply.ph.fullName' }),
  fieldHtml('input', 'phone', 'WhatsApp number', { required: true, type: 'tel', placeholder: '98XXXXXXXX', autocomplete: 'tel', i18n: 'apply.f.phone', i18nPh: 'apply.ph.phone' }),
  fieldHtml('input', 'email', 'Email address', { type: 'email', placeholder: 'you@example.com', autocomplete: 'email', i18n: 'apply.f.email', i18nPh: 'apply.ph.email' }),
  fieldHtml('input', 'city', 'City', { placeholder: 'e.g. Mumbai', autocomplete: 'address-level2', i18n: 'apply.f.city', i18nPh: 'apply.ph.city' }),
].join('\n');

const STEP2_FIELDS = () => [
  fieldHtml('select', 'investmentAmount', 'Planned investment amount', {
    required: true, options: AMOUNT_RANGES, i18n: 'apply.f.amount',
    optionKeys: ['apply.amount.under', 'apply.amount.1to5', 'apply.amount.5to10', 'apply.amount.10to50', 'apply.amount.above'],
  }),
  fieldHtml('select', 'experience', 'Trading experience', {
    options: EXPERIENCE_LEVELS, i18n: 'apply.f.experience',
    optionKeys: ['apply.exp.beginner', 'apply.exp.some', 'apply.exp.experienced'],
  }),
  fieldHtml('select', 'interest', 'I am interested in', {
    options: INTERESTS, i18n: 'apply.f.interest',
    optionKeys: ['apply.interest.account', 'apply.interest.advisory', 'apply.interest.portfolio', 'apply.interest.research', 'apply.interest.mutual', 'apply.interest.unsure'],
  }),
].join('\n');

const MESSAGE_FIELD = () =>
  fieldHtml('textarea', 'message', 'Anything we should know? (optional)', { placeholder: 'Your goals, questions, preferred time to talk…', i18n: 'apply.f.message', i18nPh: 'apply.ph.message' });

function applyFormHtml(style) {
  if (style === 'steps') {
    return `
<form id="applyForm" class="apply-form wizard" novalidate>
  <ol class="steps-bar">
    <li class="step-dot active" data-dot="1"><span>1</span><em data-i18n="apply.step.personal">Personal details</em></li>
    <li class="step-line"></li>
    <li class="step-dot" data-dot="2"><span>2</span><em data-i18n="apply.step.profile">Investment profile</em></li>
    <li class="step-line"></li>
    <li class="step-dot" data-dot="3"><span>3</span><em data-i18n="apply.step.review">Review &amp; submit</em></li>
  </ol>
  <section class="wizard-step active" data-step="1">
    <h3 data-i18n="apply.wiz.details">Your details</h3>
    <div class="form-grid">${STEP1_FIELDS()}</div>
    <p class="form-error" data-error></p>
    <div class="wizard-nav">
      <span></span>
      <button type="button" class="btn btn-green" data-next data-i18n="apply.next">Next →</button>
    </div>
  </section>
  <section class="wizard-step" data-step="2">
    <h3 data-i18n="apply.wiz.profile">Your investment profile</h3>
    <div class="form-grid">${STEP2_FIELDS()}</div>
    <p class="form-error" data-error></p>
    <div class="wizard-nav">
      <button type="button" class="btn btn-ghost" data-back data-i18n="apply.back">← Back</button>
      <button type="button" class="btn btn-green" data-next data-i18n="apply.next">Next →</button>
    </div>
  </section>
  <section class="wizard-step" data-step="3">
    <h3 data-i18n="apply.step.review">Review &amp; submit</h3>
    <dl class="review-list" id="reviewList"></dl>
    <div class="form-grid">${MESSAGE_FIELD()}</div>
    <p class="form-error" data-error></p>
    <div class="wizard-nav">
      <button type="button" class="btn btn-ghost" data-back data-i18n="apply.back">← Back</button>
      <button type="submit" class="btn btn-green" data-submit data-i18n="apply.submit">Submit Application</button>
    </div>
  </section>
</form>`;
  }
  return `
<form id="applyForm" class="apply-form" novalidate>
  <div class="form-grid">
    ${STEP1_FIELDS()}
    ${STEP2_FIELDS()}
    ${MESSAGE_FIELD()}
  </div>
  <p class="form-error" data-error></p>
  <button type="submit" class="btn btn-green btn-big" data-submit data-i18n="apply.submit">Submit Application</button>
  <p class="form-fineprint" data-i18n="apply.fineprint">By submitting, you agree to be contacted about our investment services. No spam, ever.</p>
</form>`;
}

function applyPageHtml(style, siteName) {
  const name = esc(siteName || DEFAULT_CONFIG.siteName);
  return `<section class="page-hero">
  <div class="container">
    <p class="eyebrow" data-i18n="apply.eyebrow">Start investing today</p>
    <h1 data-i18n="apply.title">Apply in under a minute</h1>
    <p class="page-hero-sub" data-i18n="apply.sub">Tell us a little about yourself and one of our representatives will call you back with a plan that fits your budget and goals.</p>
  </div>
</section>
<section class="section">
  <div class="container narrow">
    <div class="apply-card">
      ${applyFormHtml(style)}
      <div id="applySuccess" class="apply-success" hidden>
        <div class="success-icon success-anim" aria-hidden="true">
          <svg viewBox="0 0 72 72" focusable="false">
            <circle class="tick-circle" cx="36" cy="36" r="32" fill="none"></circle>
            <path class="tick-check" fill="none" d="M22 37.5 L32 47 L51 27"></path>
          </svg>
        </div>
        <h2 data-i18n="apply.success.welcome">Welcome to ${name}.</h2>
        <p class="success-msg" data-i18n="apply.success.msg">You have successfully applied! One of our representatives will contact you very soon.</p>
        <div id="contactNow" hidden>
          <p class="contact-now-title" data-i18n="apply.success.contactTitle">Want to contact one of our representatives right now?</p>
          <div class="contact-btns" id="contactBtns"></div>
        </div>
        <a class="btn btn-ghost" href="/" data-i18n="apply.success.backHome">Back to home</a>
      </div>
    </div>
    <div class="apply-assure">
      <div><b data-i18n="apply.assure.free.b">100% free</b><span data-i18n="apply.assure.free.s">No charges to apply or talk</span></div>
      <div><b data-i18n="apply.assure.quick.b">Quick response</b><span data-i18n="apply.assure.quick.s">Usually within a few hours</span></div>
      <div><b data-i18n="apply.assure.private.b">Private</b><span data-i18n="apply.assure.private.s">Your details stay with us</span></div>
    </div>
  </div>
</section>
<script src="/js/ui.js?v=1"></script>
<script src="/js/apply.js?v=7"></script>`;
}

/* ---------------------------------------------------- round-robin pick */
/** Scan from the persisted pointer for the next ACTIVE salesperson. */
function pickNext(people, pointer) {
  const n = people.length;
  if (!n) return { person: null, nextPointer: pointer };
  for (let step = 0; step < n; step++) {
    const idx = (pointer + step) % n;
    if (people[idx].active) return { person: people[idx], nextPointer: (idx + 1) % n };
  }
  return { person: null, nextPointer: pointer };
}

async function assignSalesperson() {
  const people = await store.readAll('salespersons');
  const meta = await store.get('meta', { rrPointer: 0 });
  const pointer = Number.isInteger(meta.rrPointer) ? meta.rrPointer : 0;
  const { person, nextPointer } = pickNext(people, pointer);
  if (person) await store.set('meta', { ...meta, rrPointer: nextPointer });
  return person;
}

async function nextInLine() {
  const people = await store.readAll('salespersons');
  const meta = await store.get('meta', { rrPointer: 0 });
  const pointer = Number.isInteger(meta.rrPointer) ? meta.rrPointer : 0;
  return pickNext(people, pointer).person;
}

/* -------------------------------------------------------------- telegram */
function telegramMention(person) {
  if (!person) return 'Unassigned';
  if (person.telegramUserId) {
    return `<a href="tg://user?id=${tgEsc(person.telegramUserId)}">${tgEsc(person.name)}</a>`;
  }
  if (person.telegramUsername) return `@${tgEsc(String(person.telegramUsername).replace(/^@/, ''))}`;
  return tgEsc(person.name);
}

async function sendTelegram(config, lead, person) {
  if (!config.telegramEnabled) return { status: 'skipped' };
  if (!config.telegramBotToken || !config.telegramChatId) {
    return { status: 'skipped', error: 'Telegram is enabled but the bot token or chat ID is not configured.' };
  }
  const lines = [
    `🔔 <b>New Lead: ${tgEsc(config.siteName)}</b>`,
    '',
    `<b>Name:</b> ${tgEsc(lead.fullName)}`,
    `<b>Phone:</b> ${tgEsc(lead.phone)}`,
  ];
  if (lead.email) lines.push(`<b>Email:</b> ${tgEsc(lead.email)}`);
  if (lead.city) lines.push(`<b>City:</b> ${tgEsc(lead.city)}`);
  lines.push(`<b>Investment:</b> ${tgEsc(lead.investmentAmount)}`);
  if (lead.experience) lines.push(`<b>Experience:</b> ${tgEsc(lead.experience)}`);
  if (lead.interest) lines.push(`<b>Interested in:</b> ${tgEsc(lead.interest)}`);
  if (lead.message) lines.push(`<b>Message:</b> ${tgEsc(lead.message)}`);
  lines.push('', `<b>Assigned to:</b> ${telegramMention(person)}`);
  if (lead.device) lines.push(`<b>Device:</b> ${tgEsc(lead.device)}`);
  if (lead.location) lines.push(`<b>Location:</b> ${tgEsc(lead.location)}`);
  if (lead.ip) lines.push(`<b>IP:</b> ${tgEsc(lead.ip)}`);
  if (lead.vpn === true) lines.push('<b>VPN:</b> Yes');

  try {
    const controller = new AbortController();
    const timer = setTimeout(() => controller.abort(), 15000);
    const resp = await fetch(`https://api.telegram.org/bot${config.telegramBotToken}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        chat_id: config.telegramChatId,
        text: lines.join('\n'),
        parse_mode: 'HTML',
        disable_web_page_preview: true,
      }),
      signal: controller.signal,
    });
    clearTimeout(timer);
    const data = await resp.json().catch(() => null);
    if (resp.ok && data && data.ok) return { status: 'sent' };
    const desc = (data && data.description) || `HTTP ${resp.status}`;
    return { status: 'failed', error: String(desc).slice(0, 300) };
  } catch (err) {
    return { status: 'failed', error: String(err && err.message ? err.message : err).slice(0, 300) };
  }
}

/* --------------------------------------- salesperson contact methods */
/**
 * A salesperson's contact methods are a list, managed in the admin panel:
 *   contactMethods: [{ type, label, value, url }]
 * type is whatsapp | telegram | phone | email | other. The url is always
 * built here on the server from the submitted value (never trusted from
 * the client), except for "other", where the owner supplies the full link
 * and we only check that it is an http(s) URL.
 */
const CONTACT_METHOD_TYPES = ['whatsapp', 'telegram', 'phone', 'email', 'other'];

function whatsappUrl(rawNumber, personName, siteName) {
  let digits = String(rawNumber || '').replace(/\D/g, '');
  if (/^[6-9]\d{9}$/.test(digits)) digits = '91' + digits;          // bare Indian mobile → add country code
  else if (/^0[6-9]\d{9}$/.test(digits)) digits = '91' + digits.slice(1);
  if (!digits) return '';
  const greeting = encodeURIComponent(
    `Hi ${personName}, I just applied on ${siteName} and I would like to discuss investing.`
  );
  return `https://wa.me/${digits}?text=${greeting}`;
}

function buildMethodUrl(type, value, personName, siteName) {
  const v = String(value || '').trim();
  if (!v) return '';
  if (type === 'whatsapp') return whatsappUrl(v, personName, siteName);
  if (type === 'telegram') {
    const username = v.replace(/^@/, '').trim();
    return username ? `https://t.me/${username}` : '';
  }
  if (type === 'phone') return 'tel:' + v.replace(/[\s\-()]/g, '');
  if (type === 'email') return 'mailto:' + v;
  return '';
}

/** Sanitise a submitted contactMethods list for storage on a person. */
function cleanContactMethods(input, personName, siteName) {
  if (!Array.isArray(input)) return [];
  const out = [];
  for (const raw of input.slice(0, 12)) {
    if (!raw || typeof raw !== 'object') continue;
    if (!CONTACT_METHOD_TYPES.includes(raw.type)) continue;
    const type = raw.type;
    const label = String(raw.label || '').trim().slice(0, 40);
    if (!label) continue;
    if (type === 'other') {
      const link = String(raw.url || raw.value || '').trim().slice(0, 500);
      if (!/^https?:\/\//i.test(link)) continue;
      out.push({ type, label, value: link, url: link });
      continue;
    }
    let value = String(raw.value || '').trim().slice(0, 120);
    if (!value) continue;
    if (type === 'telegram') value = value.replace(/^@/, '');
    const url = buildMethodUrl(type, value, personName, siteName);
    if (!url) continue;
    out.push({ type, label, value, url });
  }
  return out;
}

/* ------------------------------------------- contact methods for a lead */
function contactMethods(person, config) {
  if (!person) return null;
  // Preferred: the salesperson's own contact method list, in saved order.
  if (Array.isArray(person.contactMethods) && person.contactMethods.length) {
    const methods = [];
    for (const m of person.contactMethods) {
      if (!m || !m.label) continue;
      // Rebuild typed urls from the stored value so the WhatsApp greeting
      // always uses the current name and site name; "other" keeps its link.
      const url = m.type === 'other' ? String(m.url || '') : buildMethodUrl(m.type, m.value, person.name, config.siteName);
      if (url) methods.push({ type: m.type, label: m.label, url });
    }
    if (methods.length) return { name: person.name, methods };
  }
  // No contact methods means no buttons for the applicant. The Telegram
  // username and the other internal fields are for team mentions only and
  // are never turned into applicant-facing contact options.
  return null;
}

/* ---------------------------------------------------------------- app */
const app = express();
app.set('trust proxy', true);
app.disable('x-powered-by');
app.use((req, res, next) => {
  res.set({
    'X-Content-Type-Options': 'nosniff',
    'X-Frame-Options': 'SAMEORIGIN',
    'Referrer-Policy': 'strict-origin-when-cross-origin',
  });
  next();
});
app.use(express.json({ limit: '32kb' }));
app.use(express.urlencoded({ extended: false, limit: '32kb' }));
/* Images kept as base64 in lib/image-data.js (the git host rejects binary
 * uploads, so these PNGs cannot travel as files). Served before static. */
const IMAGE_DATA = require('./lib/image-data');
for (const [imgName, imgB64] of Object.entries(IMAGE_DATA)) {
  const imgBuf = Buffer.from(imgB64, 'base64');
  app.get('/img/' + imgName, (req, res) => {
    res.type('image/png');
    res.setHeader('Cache-Control', 'public, max-age=86400');
    res.send(imgBuf);
  });
}

app.use(express.static(path.join(__dirname, 'public'), { maxAge: 0 }));

/* --------------------------------------------------------- public pages */
app.get('/', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'home.html', {
    title: 'Stock Market Investing, Made Simple',
    description: `${config.siteName}: open an NSE/BSE trading account, get research-backed advice and a dedicated representative. Apply in under a minute.`,
    active: '/', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/about', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'about.html', {
    title: 'About Us',
    description: `About ${config.siteName}: who we are, how we work, and why thousands of Indians start their investing journey with us.`,
    active: '/about', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/services', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'services.html', {
    title: 'Services: Accounts, Advisory, Portfolio & Research',
    description: 'Trading account opening, investment advisory, portfolio management and research signals from ' + config.siteName + '.',
    active: '/services', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/contact', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'contact.html', {
    title: 'Contact Us',
    description: `Get in touch with ${config.siteName}, or apply online and a representative will call you back.`,
    active: '/contact', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/privacy', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'privacy.html', {
    title: 'Privacy Policy',
    description: `How ${config.siteName} collects, uses and protects your personal data.`,
    active: '', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/terms', async (req, res) => {
  const config = await getConfig();
  return view(req, res, 'terms.html', {
    title: 'Terms & Conditions',
    description: `Terms and conditions for using the ${config.siteName} website and services.`,
    active: '', siteName: config.siteName, whatsappChatNumber: config.whatsappChatNumber,
  });
});
app.get('/apply', async (req, res) => {
  const config = await getConfig();
  const content = applyPageHtml(config.formStyle === 'steps' ? 'steps' : 'single', config.siteName);
  return res.type('html').send(layout({
    title: 'Apply Now',
    description: `Apply online with ${config.siteName} and a representative will contact you very soon.`,
    active: '', siteName: config.siteName, content,
    baseUrl: baseUrlFor(req), whatsappChatNumber: config.whatsappChatNumber,
  }));
});

/* ---------------------------------------------------------- lead intake */
app.post('/api/apply', async (req, res) => {
  const body = req.body || {};
  const fullName = String(body.fullName || '').trim();
  const phone = normalisePhone(body.phone);
  const email = String(body.email || '').trim();
  const city = String(body.city || '').trim();
  const investmentAmount = String(body.investmentAmount || '').trim();
  const experience = String(body.experience || '').trim();
  const interest = String(body.interest || '').trim();
  const message = String(body.message || '').trim().slice(0, 2000);

  if (fullName.length < 2) {
    return res.status(400).json({ ok: false, error: 'Please enter your full name.' });
  }
  if (!phone) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid WhatsApp number, e.g. 9876543210 or +91 98765 43210.' });
  }
  if (email && !EMAIL_RE.test(email)) {
    return res.status(400).json({ ok: false, error: 'Please enter a valid email address, or leave it blank.' });
  }
  if (!AMOUNT_RANGES.includes(investmentAmount)) {
    return res.status(400).json({ ok: false, error: 'Please select your planned investment amount.' });
  }
  if (experience && !EXPERIENCE_LEVELS.includes(experience)) {
    return res.status(400).json({ ok: false, error: 'Please select a valid experience level.' });
  }
  if (interest && !INTERESTS.includes(interest)) {
    return res.status(400).json({ ok: false, error: 'Please select a valid service.' });
  }

  /* Duplicate limits, checked before anything is saved or sent. A
   * rejected attempt is not stored and does not trigger Telegram. */
  const ip = clientIp(req);
  const existingLeads = await store.readAll('leads');
  if (!isPrivateIp(ip)) {
    // At most 2 applications from one IP in the system at any time.
    // Deleting a lead in the admin frees its slot again.
    const sameIpCount = existingLeads.filter((l) => l.ip && l.ip === ip).length;
    if (sameIpCount >= 2) {
      return res.status(400).json({ ok: false, error: "It seems like you've already submitted an application." });
    }
  }
  const newPhoneKey = phoneKey(phone);
  if (newPhoneKey &&
      existingLeads.some((l) => phoneKey(l.phone) === newPhoneKey)) {
    return res.status(400).json({ ok: false, error: 'This phone number has already been used to submit an application.' });
  }
  const emailKey = email.toLowerCase();
  if (emailKey &&
      existingLeads.some((l) => String(l.email || '').trim().toLowerCase() === emailKey)) {
    return res.status(400).json({ ok: false, error: 'This email address has already been used to submit an application.' });
  }

  const config = await getConfig();
  const person = await assignSalesperson();
  const geo = await lookupIpGeo(ip);

  const lead = {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
    fullName,
    phone,
    phoneAsEntered: String(body.phone || '').trim(),
    email,
    city,
    investmentAmount,
    experience,
    interest,
    message,
    assignedTo: person ? person.id : null,
    assignedName: person ? person.name : null,
    note: '',
    telegramStatus: 'skipped',
    telegramError: '',
    userAgent: String(req.headers['user-agent'] || '').slice(0, 300),
    ip,
    device: parseDevice(req.headers['user-agent']),
    location: geo.location,
    vpn: geo.vpn,
  };

  // Telegram alert: a failure here must never break the submission.
  try {
    const tg = await sendTelegram(config, lead, person);
    lead.telegramStatus = tg.status;
    lead.telegramError = tg.error || '';
  } catch (err) {
    lead.telegramStatus = 'failed';
    lead.telegramError = String(err && err.message ? err.message : err).slice(0, 300);
  }

  await store.append('leads', lead);

  return res.json({
    ok: true,
    message: 'You have successfully applied! One of our representatives will contact you very soon.',
    contact: contactMethods(person, config),
  });
});

/* ---------------------------------------------------------------- admin */
function adminShell(title, content, scripts, siteName) {
  const name = esc(siteName || DEFAULT_CONFIG.siteName);
  const initial = esc((siteName || 'S').trim().charAt(0).toUpperCase() || 'S');
  return `<!DOCTYPE html>
<html lang="en">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width, initial-scale=1.0">
<title>${esc(title)} | ${name} Admin</title>
<link rel="preconnect" href="https://fonts.googleapis.com">
<link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>
<link href="https://fonts.googleapis.com/css2?family=Space+Grotesk:wght@500;600;700&family=Inter:wght@400;500;600;700;800&display=swap" rel="stylesheet">
<link rel="stylesheet" href="/css/style.css?v=11">
<link rel="stylesheet" href="/css/admin.css?v=10">
<link rel="icon" type="image/svg+xml" href="/img/favicon.svg">
</head>
<body class="admin-body">
${content}
${scripts}
</body>
</html>`;
}

app.get('/admin', async (req, res) => {
  const config = await getConfig();
  await sessionSecretReady;
  if (isAuthed(req)) {
    const content = fs.readFileSync(path.join(VIEWS, 'admin.html'), 'utf8');
    return res.type('html').send(adminShell('Dashboard', content, '<script src="/js/ui.js?v=1"></script><script src="/js/admin.js?v=8"></script>', config.siteName));
  }
  const error = req.query.error ? '<p class="form-error">Incorrect password. Please try again.</p>' : '';
  const locked = req.query.locked ? '<p class="form-error">Too many failed attempts. Please wait 15 minutes and try again.</p>' : '';
  const content = fs.readFileSync(path.join(VIEWS, 'admin-login.html'), 'utf8')
    .replace('<!--ERROR-->', locked || error)
    .replaceAll('{{SITE_NAME}}', esc(config.siteName))
    .replaceAll('{{SITE_INITIAL}}', esc(config.siteName.trim().charAt(0).toUpperCase() || 'S'));
  return res.type('html').send(adminShell('Admin Sign In', content, '', config.siteName));
});

app.post('/admin/login', async (req, res) => {
  const ip = req.ip || 'unknown';
  if (loginLocked(ip)) return res.redirect('/admin?locked=1');
  await sessionSecretReady;
  if (passwordMatches(req.body && req.body.password)) {
    loginAttempts.delete(ip);
    res.setHeader('Set-Cookie',
      `${SESSION_COOKIE}=${signSession()}; HttpOnly; Path=/; SameSite=Lax; Max-Age=${SESSION_TTL_MS / 1000}`);
    return res.redirect('/admin');
  }
  noteLoginFail(ip);
  return res.redirect('/admin?error=1');
});

app.post('/admin/logout', (req, res) => {
  res.setHeader('Set-Cookie', `${SESSION_COOKIE}=; HttpOnly; Path=/; SameSite=Lax; Max-Age=0`);
  return res.redirect('/admin');
});

/* ------------------------------------------------------------ admin API */
app.get('/api/admin/data', requireAuth, async (req, res) => {
  const [leads, people, config, next] = await Promise.all([
    store.readAll('leads'),
    store.readAll('salespersons'),
    getConfig(),
    nextInLine(),
  ]);
  const today = new Date().toISOString().slice(0, 10);
  const newestFirst = [...leads].reverse();
  res.json({
    ok: true,
    stats: {
      totalLeads: leads.length,
      leadsToday: leads.filter((l) => String(l.createdAt || '').slice(0, 10) === today).length,
      salespersons: people.filter((p) => p.active).length,
      totalSalespersons: people.length,
      nextInLine: next ? next.name : null,
      nextInLineId: next ? next.id : null,
      telegramSent: leads.filter((l) => l.telegramStatus === 'sent').length,
    },
    recentLeads: newestFirst.slice(0, 8),
    salespersons: people,
    config,
  });
});

app.get('/api/admin/leads', requireAuth, async (req, res) => {
  const leads = await store.readAll('leads');
  res.json({ ok: true, leads: [...leads].reverse() });
});

app.patch('/api/admin/leads/:id', requireAuth, async (req, res) => {
  const leads = await store.readAll('leads');
  const lead = leads.find((l) => l.id === req.params.id);
  if (!lead) return res.status(404).json({ ok: false, error: 'Lead not found.' });
  if (req.body && typeof req.body.note === 'string') {
    lead.note = req.body.note.slice(0, 4000);
  }
  await store.writeAll('leads', leads);
  return res.json({ ok: true, lead });
});

app.delete('/api/admin/leads/:id', requireAuth, async (req, res) => {
  const leads = await store.readAll('leads');
  const kept = leads.filter((l) => l.id !== req.params.id);
  if (kept.length === leads.length) return res.status(404).json({ ok: false, error: 'Lead not found.' });
  await store.writeAll('leads', kept);
  return res.json({ ok: true });
});

function cleanPerson(body, existing, siteName) {
  const str = (v, max) => String(v === undefined || v === null ? '' : v).trim().slice(0, max);
  const person = existing || {
    id: crypto.randomUUID(),
    createdAt: new Date().toISOString(),
  };
  person.name = str(body.name, 80);
  person.active = body.active === undefined ? (existing ? Boolean(person.active) : true) : Boolean(body.active);
  person.whatsapp = str(body.whatsapp, 32);
  person.telegramUsername = str(body.telegramUsername, 64).replace(/^@/, '');
  person.telegramUserId = str(body.telegramUserId, 32).replace(/\D/g, '');
  person.phone = str(body.phone, 32);
  person.email = str(body.email, 120);
  person.contactMethods = cleanContactMethods(body.contactMethods, person.name, siteName || DEFAULT_CONFIG.siteName);
  return person;
}

app.post('/api/admin/salespersons', requireAuth, async (req, res) => {
  const config = await getConfig();
  const person = cleanPerson(req.body || {}, null, config.siteName);
  if (person.name.length < 2) return res.status(400).json({ ok: false, error: 'Please enter the salesperson\u2019s name.' });
  if (person.email && !EMAIL_RE.test(person.email)) return res.status(400).json({ ok: false, error: 'Please enter a valid email address, or leave it blank.' });
  const people = await store.readAll('salespersons');
  people.push(person);
  await store.writeAll('salespersons', people);
  return res.json({ ok: true, person });
});

app.patch('/api/admin/salespersons/:id', requireAuth, async (req, res) => {
  const people = await store.readAll('salespersons');
  const existing = people.find((p) => p.id === req.params.id);
  if (!existing) return res.status(404).json({ ok: false, error: 'Salesperson not found.' });
  const config = await getConfig();
  const person = cleanPerson({ ...existing, ...(req.body || {}) }, existing, config.siteName);
  if (person.name.length < 2) return res.status(400).json({ ok: false, error: 'Please enter the salesperson\u2019s name.' });
  if (person.email && !EMAIL_RE.test(person.email)) return res.status(400).json({ ok: false, error: 'Please enter a valid email address, or leave it blank.' });
  await store.writeAll('salespersons', people);
  return res.json({ ok: true, person });
});

app.delete('/api/admin/salespersons/:id', requireAuth, async (req, res) => {
  const people = await store.readAll('salespersons');
  const kept = people.filter((p) => p.id !== req.params.id);
  if (kept.length === people.length) return res.status(404).json({ ok: false, error: 'Salesperson not found.' });
  await store.writeAll('salespersons', kept);
  return res.json({ ok: true });
});

app.put('/api/admin/config', requireAuth, async (req, res) => {
  const body = req.body || {};
  const current = await getConfig();
  const next = { ...current };
  if (typeof body.siteName === 'string' && body.siteName.trim()) {
    next.siteName = body.siteName.trim().slice(0, 60);
  }
  if (body.telegramEnabled !== undefined) next.telegramEnabled = Boolean(body.telegramEnabled);
  if (typeof body.telegramBotToken === 'string') next.telegramBotToken = body.telegramBotToken.trim().slice(0, 200);
  if (typeof body.telegramChatId === 'string') next.telegramChatId = body.telegramChatId.trim().slice(0, 64);
  if (typeof body.whatsappChatNumber === 'string') next.whatsappChatNumber = body.whatsappChatNumber.trim().slice(0, 32);
  if (body.formStyle === 'single' || body.formStyle === 'steps') next.formStyle = body.formStyle;
  await store.set('config', next);
  return res.json({ ok: true, config: next });
});

/* ------------------------------------------------------------------ 404 */
app.use(async (req, res) => {
  const config = await getConfig();
  const content = `<section class="page-hero"><div class="container">
    <h1 data-i18n="err.404.title">Page not found</h1>
    <p class="page-hero-sub"><span data-i18n="err.404.text">The page you are looking for does not exist.</span> <a href="/" style="color:var(--green)" data-i18n="err.404.link">Return to the homepage</a>.</p>
  </div></section>`;
  res.status(404).type('html').send(layout({
    title: 'Page Not Found', description: 'Page not found.', active: '', content, siteName: config.siteName,
    baseUrl: baseUrlFor(req), whatsappChatNumber: config.whatsappChatNumber,
  }));
});

/* ------------------------------------------------------------ startup */
// Locally (`npm start`) this file is run directly and starts a listener.
// On Vercel, api/index.js requires this module and uses the exported app
// as the serverless function handler, so no listener is started there.
if (require.main === module) {
  app.listen(PORT, () => {
    console.log(`StockEdge: http://localhost:${PORT}`);
    console.log(`Admin panel: http://localhost:${PORT}/admin`);
    console.log(`Data store: ${store.KV_ENABLED ? 'Upstash Redis (KV)' : 'local JSON files in data/'}`);
  });
}

module.exports = app;
