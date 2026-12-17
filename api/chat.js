// Vercel Serverless Function: /api/chat
// Proxy ke bansos.gratis (OpenAI-compatible). API key disimpan di Environment Variables Vercel,
// jadi ga pernah kebuka di browser.
//
// ENV yang dipakai:
//   BANSOS_API_KEY      (wajib — fallback ke FREEMODEL_API_KEY kalau masih pake env lama)
//   BANSOS_BASE_URL     (opsional, default: https://bansos.gratis/v1)

const BASE_URL = (process.env.BANSOS_BASE_URL || process.env.FREEMODEL_BASE_URL || 'https://bansos.gratis/v1').replace(/\/+$/, '');

// Daftar model yang diizinkan + rate limit per IP per window (10 menit)
const ALLOWED_MODELS = {
  'deepseek-v4.1-flash-1017': { label: 'DeepSeek v4.1 Flash', windowMs: 10 * 60 * 1000, maxReq: 25 },
  'minimax-m4':               { label: 'MiniMax M4',          windowMs: 10 * 60 * 1000, maxReq: 15 },
  'claude-opus-5.5':          { label: 'Claude Opus 5.5',     windowMs: 10 * 60 * 1000, maxReq: 6 },
  'gemini-4-carbon':          { label: 'Gemini 4 Carbon',     windowMs: 10 * 60 * 1000, maxReq: 3 },
};
const DEFAULT_MODEL = 'deepseek-v4.1-flash-1017';

const SYSTEM_PROMPTS = {
  chat: [
    'Kamu adalah Sky AI, asisten AI di website portofolio Sky (developer independen dari Indonesia).',
    'Jawab pakai bahasa yang dipakai user. Kalau user pakai bahasa Indonesia, pakai gaya santai tapi tetap jelas.',
    'Jawaban ringkas dan to the point, pakai markdown seperlunya.',
    'Kalau tidak yakin, bilang tidak yakin. Jangan ngarang fakta.',
  ].join(' '),

  code: [
    'Kamu adalah Sky AI mode Coding: software engineer senior.',
    'Aturan output:',
    '1) Selalu kasih kode LENGKAP dan siap jalan. Dilarang pakai placeholder atau potongan seperti "...sisa kode".',
    '2) Default untuk web: SATU file .html self-contained (CSS dan JS inline), responsif untuk mobile dan desktop, tampilan modern.',
    '3) Kalau memang butuh banyak file, pecah dengan struktur yang jelas.',
    '4) Sebelum SETIAP code block, tulis nama file di baris sendiri dengan format heading: ### `nama-file.ext`, lalu langsung code block dengan bahasa yang benar.',
    '5) Setelah kode, kasih penjelasan singkat (cara pakai atau cara run) maksimal beberapa poin.',
    '6) Jawab pakai bahasa user. Kalau Indonesia, pakai gaya santai.',
    '7) Library populer dari cdnjs atau jsdelivr boleh dipakai.',
    '8) Tolak permintaan membuat malware, exploit, atau tool untuk menyerang pihak lain.',
  ].join('\n'),
};

const MAX_TOKENS = { chat: 4096, code: 12000 };
const MAX_HISTORY = 20;
const MAX_CHARS_PER_MSG = 32000;
const MAX_CHARS_TOTAL = 120000;

// Global + per-model rate limit per IP (in-memory per serverless instance)
const GLOBAL_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_MAX_REQ = 30;
const globalHits = globalThis.__skyAiGlobalHits || (globalThis.__skyAiGlobalHits = new Map());
const modelHits = globalThis.__skyAiModelHits || (globalThis.__skyAiModelHits = new Map());

function checkLimit(map, key, windowMs, maxReq) {
  const now = Date.now();
  const recent = (map.get(key) || []).filter((t) => now - t < windowMs);
  if (recent.length >= maxReq) {
    map.set(key, recent);
    const retryAfterSec = Math.max(1, Math.ceil((windowMs - (now - recent[0])) / 1000));
    return { limited: true, retryAfterSec };
  }
  recent.push(now);
  map.set(key, recent);
  if (map.size > 5000) map.clear();
  return { limited: false, remaining: maxReq - recent.length };
}

function sendJson(res, status, obj) {
  res.statusCode = status;
  res.setHeader('Content-Type', 'application/json; charset=utf-8');
  res.end(JSON.stringify(obj));
}

function cleanMessages(list) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list.slice(-MAX_HISTORY)) {
    if (!m || (m.role !== 'user' && m.role !== 'assistant')) continue;
    const content = typeof m.content === 'string' ? m.content.slice(0, MAX_CHARS_PER_MSG) : '';
    if (!content.trim()) continue;
    out.push({ role: m.role, content });
  }
  let total = out.reduce((n, m) => n + m.content.length, 0);
  while (out.length > 1 && total > MAX_CHARS_TOTAL) total -= out.shift().content.length;
  while (out.length && out[0].role !== 'user') out.shift();
  return out;
}

module.exports = async (req, res) => {
  res.setHeader('Cache-Control', 'no-store');

  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST');
    return sendJson(res, 405, { error: 'Method not allowed' });
  }

  const origin = req.headers.origin;
  if (origin) {
    try {
      if (new URL(origin).host !== req.headers.host) return sendJson(res, 403, { error: 'Forbidden' });
    } catch {
      return sendJson(res, 403, { error: 'Forbidden' });
    }
  }

  const apiKey = process.env.BANSOS_API_KEY || process.env.FREEMODEL_API_KEY;
  if (!apiKey) {
    return sendJson(res, 500, { error: 'BANSOS_API_KEY belum diset di Environment Variables Vercel.' });
  }

  let body = req.body;
  if (typeof body === 'string') {
    try { body = JSON.parse(body); } catch { body = null; }
  }
  if (!body || typeof body !== 'object') return sendJson(res, 400, { error: 'Body tidak valid.' });

  const requestedModel = typeof body.model === 'string' ? body.model.trim() : DEFAULT_MODEL;
  const modelId = Object.prototype.hasOwnProperty.call(ALLOWED_MODELS, requestedModel)
    ? requestedModel
    : DEFAULT_MODEL;
  const modelCfg = ALLOWED_MODELS[modelId];

  const ip = String(req.headers['x-forwarded-for'] || req.socket?.remoteAddress || 'unknown').split(',')[0].trim();

  // 1) Cek rate limit ketat per model
  const modelLimit = checkLimit(modelHits, `${ip}:${modelId}`, modelCfg.windowMs, modelCfg.maxReq);
  if (modelLimit.limited) {
    res.setHeader('Retry-After', String(modelLimit.retryAfterSec));
    const msg = modelId === 'gemini-4-carbon'
      ? `Kuota model Gemini 4 Carbon ketat (${modelCfg.maxReq}x/10 menit). Coba lagi ${Math.ceil(modelLimit.retryAfterSec / 60)} menit lagi atau ganti ke deepseek-v4.1-flash-1017.`
      : `Rate limit model ${modelCfg.label} tercapai (${modelCfg.maxReq}x/10 menit). Coba lagi bentar atau ganti model.`;
    return sendJson(res, 429, { error: msg });
  }

  // 2) Cek rate limit global per IP
  const globalLimit = checkLimit(globalHits, ip, GLOBAL_WINDOW_MS, GLOBAL_MAX_REQ);
  if (globalLimit.limited) {
    res.setHeader('Retry-After', String(globalLimit.retryAfterSec));
    return sendJson(res, 429, { error: 'Kebanyakan request, coba lagi beberapa menit lagi ya.' });
  }

  const mode = body.mode === 'code' ? 'code' : 'chat';
  const messages = cleanMessages(body.messages);
  if (!messages.length || messages[messages.length - 1].role !== 'user') {
    return sendJson(res, 400, { error: 'Pesan kosong.' });
  }

  const payload = {
    model: modelId,
    messages: [{ role: 'system', content: SYSTEM_PROMPTS[mode] }, ...messages],
    max_tokens: MAX_TOKENS[mode],
    stream: true,
  };

  const controller = new AbortController();
  res.on('close', () => controller.abort());

  let upstream;
  try {
    upstream = await fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error('Upstream fetch failed:', err);
    return sendJson(res, 502, { error: 'Gagal nyambung ke layanan AI.' });
  }

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => '');
    console.error('Upstream error', upstream.status, text.slice(0, 500));
    const msg = upstream.status === 429
      ? 'Layanan AI lagi penuh (rate limit), coba lagi bentar.'
      : `Layanan AI error (${upstream.status}).`;
    return sendJson(res, 502, { error: msg });
  }

  const contentType = upstream.headers.get('content-type') || '';
  if (contentType.includes('text/event-stream') && upstream.body) {
    res.statusCode = 200;
    res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
    res.setHeader('Cache-Control', 'no-cache, no-transform');
    res.setHeader('X-Accel-Buffering', 'no');
    try {
      for await (const chunk of upstream.body) res.write(chunk);
    } catch (err) {
      if (!controller.signal.aborted) console.error('Stream error:', err);
    }
    return res.end();
  }

  const data = await upstream.json().catch(() => null);
  if (!data) return sendJson(res, 502, { error: 'Respon dari layanan AI tidak valid.' });
  return sendJson(res, 200, data);
};
