/**
 * POST /api/extract-article  (CommonJS - Vercel serverless function)
 * Body: { "url": "https://..." }
 * Fetches a public web page and returns its title and main text.
 * Only http(s) URLs to public hosts are fetched (no localhost or private networks).
 */
const net = require('net');
const dns = require('dns').promises;

const ALLOWED_ORIGINS = ['https://imkathir.github.io'];
const MAX_BYTES = 2 * 1024 * 1024;
const TIMEOUT_MS = 10000;

function applyCors(req, res, methods) {
  const origin = req.headers.origin;
  if (origin && ALLOWED_ORIGINS.includes(origin)) {
    res.setHeader('Access-Control-Allow-Origin', origin);
    res.setHeader('Access-Control-Allow-Methods', methods);
    res.setHeader('Access-Control-Allow-Headers', 'Content-Type');
    res.setHeader('Access-Control-Max-Age', '86400');
  }
  res.setHeader('Vary', 'Origin');
}

function isPrivateAddress(ip) {
  if (net.isIPv6(ip)) {
    const lower = ip.toLowerCase();
    return lower === '::1' || lower === '::' || lower.startsWith('fc') || lower.startsWith('fd') || lower.startsWith('fe80');
  }
  const [a, b] = ip.split('.').map(Number);
  return (
    a === 10 || a === 127 || a === 0 ||
    (a === 169 && b === 254) ||
    (a === 172 && b >= 16 && b <= 31) ||
    (a === 192 && b === 168) ||
    (a === 100 && b >= 64 && b <= 127)
  );
}

/** Returns an error message when the URL must not be fetched, or null when it is allowed. */
async function checkUrl(raw) {
  let url;
  try {
    url = new URL(raw);
  } catch {
    return 'Enter a full link starting with https://';
  }
  if (url.protocol !== 'https:' && url.protocol !== 'http:') return 'Only http and https links are supported.';
  if (url.username || url.password) return 'Links with login details are not supported.';
  const host = url.hostname.replace(/^\[|\]$/g, '');
  if (host === 'localhost' || host.endsWith('.local')) return 'That address is not allowed.';
  const addresses = net.isIP(host) ? [host] : (await dns.lookup(host, { all: true })).map((a) => a.address);
  if (addresses.length === 0 || addresses.some(isPrivateAddress)) return 'That address is not allowed.';
  return null;
}

const ENTITIES = { amp: '&', lt: '<', gt: '>', quot: '"', apos: "'", nbsp: ' ' };

function decodeEntities(s) {
  return s
    .replace(/&#x([0-9a-f]+);/gi, (_, h) => String.fromCodePoint(parseInt(h, 16)))
    .replace(/&#(\d+);/g, (_, d) => String.fromCodePoint(parseInt(d, 10)))
    .replace(/&([a-z]+);/gi, (m, name) => ENTITIES[name.toLowerCase()] ?? m);
}

/** Reduces an HTML page to its article title and body text. */
function extractFromHtml(html) {
  const titleMatch = html.match(/<title[^>]*>([\s\S]*?)<\/title>/i);
  const title = titleMatch ? decodeEntities(titleMatch[1]).replace(/\s+/g, ' ').trim() : '';

  let body = html
    .replace(/<!--[\s\S]*?-->/g, ' ')
    .replace(/<(script|style|noscript|svg|iframe|form|button|select|option|template)\b[\s\S]*?<\/\1>/gi, ' ')
    .replace(/<(nav|header|footer|aside)\b[\s\S]*?<\/\1>/gi, ' ');

  const article = body.match(/<article\b[^>]*>([\s\S]*?)<\/article>/i) || body.match(/<main\b[^>]*>([\s\S]*?)<\/main>/i);
  if (article) body = article[1];
  else {
    const bodyTag = body.match(/<body\b[^>]*>([\s\S]*?)<\/body>/i);
    if (bodyTag) body = bodyTag[1];
  }

  const text = decodeEntities(
    body
      .replace(/<br\s*\/?>/gi, '\n')
      .replace(/<\/(p|div|h[1-6]|li|blockquote|tr|section)>/gi, '\n')
      .replace(/<[^>]+>/g, ' ')
  )
    .split('\n')
    .map((line) => line.replace(/\s+/g, ' ').trim())
    .filter((line) => line.length > 0)
    .join('\n');

  return { title, text };
}

async function fetchPage(url) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), TIMEOUT_MS);
  try {
    const res = await fetch(url, {
      redirect: 'follow',
      signal: controller.signal,
      headers: { 'User-Agent': 'kathir-audio-studio/1.0 (article reader)', Accept: 'text/html,application/xhtml+xml' },
    });
    if (!res.ok) throw Object.assign(new Error(`The page returned HTTP ${res.status}.`), { status: 422 });
    const type = res.headers.get('content-type') || '';
    if (!type.includes('html') && !type.includes('text/plain')) {
      throw Object.assign(new Error('That link is not a web page.'), { status: 422 });
    }
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length > MAX_BYTES) throw Object.assign(new Error('The page is too large to read.'), { status: 413 });
    return buf.toString('utf8');
  } finally {
    clearTimeout(timer);
  }
}

module.exports = async function handler(req, res) {
  applyCors(req, res, 'POST, OPTIONS');
  if (req.method === 'OPTIONS') {
    res.status(204).end();
    return;
  }
  res.setHeader('Cache-Control', 'no-store');
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    res.status(405).json({ success: false, error: 'Method not allowed. Use POST.' });
    return;
  }
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const raw = String(body.url || '').trim();
    if (!raw) {
      res.status(400).json({ success: false, error: 'Paste a link to read.' });
      return;
    }
    const problem = await checkUrl(raw);
    if (problem) {
      res.status(400).json({ success: false, error: problem });
      return;
    }
    const html = await fetchPage(raw);
    const { title, text } = extractFromHtml(html);
    if (text.length < 80) {
      res.status(422).json({
        success: false,
        error: 'Could not find article text on that page. Paste the text instead.',
      });
      return;
    }
    res.status(200).json({ success: true, title, text });
  } catch (err) {
    const status = err.status || (err.name === 'AbortError' ? 504 : 502);
    res.status(status).json({
      success: false,
      error: err.name === 'AbortError' ? 'The page took too long to load.' : err.message || 'Could not fetch that page.',
    });
  }
};

module.exports.extractFromHtml = extractFromHtml;
module.exports.checkUrl = checkUrl;
