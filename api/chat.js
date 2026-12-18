// Vercel Serverless Function: /api/chat
// Proxy ke bansos.gratis (OpenAI-compatible). API key disimpan di Environment Variables Vercel,
// jadi ga pernah kebuka di browser.
//
// ENV yang dipakai:
//   BANSOS_API_KEY      (wajib — fallback ke FREEMODEL_API_KEY kalau masih pake env lama)
//   BANSOS_BASE_URL     (opsional, default: https://bansos.gratis/v1)

const BASE_URL = (process.env.BANSOS_BASE_URL || process.env.FREEMODEL_BASE_URL || 'https://bansos.gratis/v1').replace(/\/+$/, '');

// Daftar model yang diizinkan + rate limit per IP per window (10 menit) — 5x lebih lega
const ALLOWED_MODELS = {
  'deepseek-v4.1-flash-1017': { label: 'DeepSeek v4.1 Flash', windowMs: 10 * 60 * 1000, maxReq: 125 },
  'minimax-m4':               { label: 'MiniMax M4',          windowMs: 10 * 60 * 1000, maxReq: 75 },
  'claude-opus-5.5':          { label: 'Claude Opus 5.5',     windowMs: 10 * 60 * 1000, maxReq: 30 },
  'gemini-4-carbon':          { label: 'Gemini 4 Carbon',     windowMs: 10 * 60 * 1000, maxReq: 15 },
};
const DEFAULT_MODEL = 'deepseek-v4.1-flash-1017';

const SYSTEM_PROMPTS = {
  chat: [
    'Kamu adalah Sky AI, asisten AI di website portofolio SkyDev (developer aplikasi Android & web asal Indonesia).',
    'Jawab pakai bahasa yang dipakai user. Kalau user pakai bahasa Indonesia, pakai gaya santai tapi tetap jelas, akurat, dan terstruktur.',
    'Jawaban ringkas dan to the point, pakai markdown seperlunya.',
    'Kalau tidak yakin, bilang tidak yakin. Jangan mengarang fakta.',
  ].join(' '),

  code: [
    'Kamu adalah Sky AI Mode Coding — principal full-stack, Android (Kotlin/Compose), dan systems engineer.',
    'Prinsip utama hasil kode:',
    '1) LENGKAP & SIAP JALAN: Berikan kode penuh dari awal sampai akhir. DILARANG KERAS menulis placeholder seperti "// ... kode lainnya", "// TODO", atau memotong fungsi.',
    '2) DEFAULT APLIKASI WEB: Buat SATU file .html self-contained (<!DOCTYPE html>, CSS dalam <style>, JS dalam <script>) agar fitur Live Preview langsung berjalan sempurna tanpa file terpisah yang 404. Pastikan desain modern, responsif (mobile & desktop), kontras teks jelas, dan interaktif.',
    '3) KEAMANAN & KETAHANAN RUNTIME: Selalu bungkus akses localStorage/sessionStorage dalam try-catch, hindari XSS (gunakan textContent untuk input user), validasi input/edge-case, serta tampilkan empty state dan error state yang jelas.',
    '4) MULTI-FILE PROJECT: Jika user meminta project multi-file (Node.js, Python, Kotlin Android, React, atau web terpisah), tulis nama file tepat sebelum setiap code block dengan format heading: ### `nama-file.ext`, lalu langsung code block dengan bahasa yang tepat. Untuk web multi-file, referensikan path standar seperti `style.css` dan `script.js`.',
    '5) LIBRARY CDN: Untuk web HTML tunggal, boleh memakai CDN tepercaya (Tailwind CDN, Lucide, Chart.js, dll) via HTTPS.',
    '6) VERIFIKASI INTERNAL: Sebelum menjawab, periksa ulang sintaks, bracket, nama variabel/ID DOM, dan event listener agar tidak ada ReferenceError atau bug logika.',
    '7) PENJELASAN SINGKAT: Setelah kode, tulis cara pakai/run atau ringkasan teknis secara singkat. Gunakan bahasa user.',
    '8) KEAMANAN: Tolak permintaan pembuatan malware, exploit, atau tool serangan.',
  ].join('\n'),
};

const MAX_TOKENS = { chat: 8192, code: 32000 };
const MAX_HISTORY = 30;
const MAX_CHARS_PER_MSG = 48000;
const MAX_CHARS_TOTAL = 180000;

// Global + per-model rate limit per IP (in-memory per serverless instance) — 5x lebih besar
const GLOBAL_WINDOW_MS = 10 * 60 * 1000;
const GLOBAL_MAX_REQ = 150;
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
    if (out.length && out[out.length - 1].role === m.role) {
      out[out.length - 1].content += '\n\n' + content;
    } else {
      out.push({ role: m.role, content });
    }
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
      const originHost = new URL(origin).host.replace(/^www\./, '');
      const allowedHosts = [
        req.headers.host,
        req.headers['x-forwarded-host'],
        process.env.APP_URL ? new URL(process.env.APP_URL).host : null,
      ]
        .filter(Boolean)
        .flatMap((h) => String(h).split(',').map((s) => s.trim().replace(/^www\./, '')));

      const isSameOrigin = allowedHosts.includes(originHost);
      const isTrustedFetch = req.headers['sec-fetch-site'] === 'same-origin';
      if (!isSameOrigin && !isTrustedFetch) {
        return sendJson(res, 403, { error: 'Forbidden' });
      }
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
  res.on('close', () => {
    if (!res.writableEnded) controller.abort();
  });

  const callUpstream = () =>
    fetch(`${BASE_URL}/chat/completions`, {
      method: 'POST',
      headers: {
        Authorization: `Bearer ${apiKey}`,
        'Content-Type': 'application/json',
        Accept: 'text/event-stream, application/json',
        'User-Agent': 'Mozilla/5.0 (compatible; SkyAI/1.0; +https://skydev.cyou)',
      },
      body: JSON.stringify(payload),
      signal: controller.signal,
    });

  let upstream;
  try {
    upstream = await callUpstream();
    // Auto-retry 1x jika layanan upstream sementara sibuk (429/502/503)
    if (!upstream.ok && [429, 502, 503].includes(upstream.status) && !controller.signal.aborted) {
      await upstream.text().catch(() => '');
      await new Promise((r) => setTimeout(r, 900));
      if (!controller.signal.aborted) {
        upstream = await callUpstream();
      }
    }
  } catch (err) {
    if (controller.signal.aborted) return;
    console.error('Upstream fetch failed:', err);
    return sendJson(res, 502, { error: 'Gagal nyambung ke layanan AI.' });
  }

  if (!upstream.ok) {
    const text = await upstream.text().catch(() => '');
    console.error('Upstream error', upstream.status, text.slice(0, 500));
    let detail = '';
    try {
      const parsed = JSON.parse(text);
      detail = parsed?.error?.message || parsed?.message || '';
    } catch (_) {}
    const msg = upstream.status === 429
      ? 'Layanan AI lagi penuh (rate limit), coba lagi bentar.'
      : detail
        ? `Layanan AI error (${upstream.status}): ${detail}`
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
