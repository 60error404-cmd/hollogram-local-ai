'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { Agent, fetch: ollamaFetch } = require('undici');

const ROOT = __dirname;
const STATIC_DIR = path.join(ROOT, 'static');

function loadEnv(file) {
  if (!fs.existsSync(file)) return;
  for (const rawLine of fs.readFileSync(file, 'utf8').split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line || line.startsWith('#')) continue;
    const index = line.indexOf('=');
    if (index < 1) continue;
    const key = line.slice(0, index).trim();
    let value = line.slice(index + 1).trim();
    if ((value.startsWith('"') && value.endsWith('"')) ||
        (value.startsWith("'") && value.endsWith("'"))) value = value.slice(1, -1);
    if (!(key in process.env)) process.env[key] = value;
  }
}
loadEnv(path.join(ROOT, '.env'));

const HOST = process.env.HOST || '0.0.0.0';
const PORT = Number.parseInt(process.env.PORT || '8000', 10);
const OLLAMA_BASE_URL = (process.env.OLLAMA_BASE_URL || 'http://127.0.0.1:11434').replace(/\/+$/, '');
const OLLAMA_MODEL = (process.env.OLLAMA_MODEL || '').trim();
const ollamaDispatcher = new Agent({ connectTimeout: 0, headersTimeout: 0, bodyTimeout: 0 });
const MIME_TYPES = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.webmanifest': 'application/manifest+json'
};

function json(res, status, data, extraHeaders = {}) {
  const body = JSON.stringify(data);
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff',
    ...extraHeaders
  });
  res.end(body);
}

async function readJson(req, limit = 2 * 1024 * 1024) {
  const chunks = [];
  let size = 0;
  for await (const chunk of req) {
    size += chunk.length;
    if (size > limit) throw Object.assign(new Error('Request body is too large.'), { status: 413 });
    chunks.push(chunk);
  }
  try {
    return JSON.parse(Buffer.concat(chunks).toString('utf8'));
  } catch {
    throw Object.assign(new Error('Request body must be valid JSON.'), { status: 400 });
  }
}

async function ollamaRequest(endpoint, options = {}) {
  return ollamaFetch(OLLAMA_BASE_URL + endpoint, {
    ...options,
    dispatcher: ollamaDispatcher,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
}

async function listModels() {
  let response;
  try {
    response = await ollamaRequest('/api/tags');
  } catch (error) {
    const detail = 'Cannot reach Ollama at ' + OLLAMA_BASE_URL + '. Check OLLAMA_BASE_URL and make sure the Ollama service is running.';
    throw Object.assign(new Error(detail), { status: 503 });
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 600);
    throw Object.assign(new Error('Ollama returned HTTP ' + response.status + ': ' + detail), { status: 502 });
  }
  const data = await response.json();
  const models = Array.isArray(data.models)
    ? data.models.map(item => item && item.name).filter(Boolean)
    : [];
  const model = OLLAMA_MODEL || models[0] || null;
  return {
    models,
    model,
    modelSource: OLLAMA_MODEL ? 'configured' : 'auto'
  };
}


function sendSse(res, event) {
  if (!res.destroyed && !res.writableEnded) {
    res.write('data: ' + JSON.stringify(event) + '\n\n');
  }
}

async function handleChat(req, res) {
  const body = await readJson(req);
  if (!Array.isArray(body.messages) || body.messages.length < 1 || body.messages.length > 40) {
    return json(res, 400, { detail: 'Send between 1 and 40 chat messages.' });
  }

  const messages = [];
  for (const message of body.messages) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' || !message.content.trim() || message.content.length > 20000) {
      return json(res, 400, { detail: 'A chat message has an invalid role or content.' });
    }
    messages.push({ role: message.role, content: message.content });
  }

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff'
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(': Holo is waiting for Ollama\n\n');

  // Keep the browser/tunnel connection active while an Ollama model is loading or thinking.
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n');
  }, 10000);

  try {
    const selected = await listModels();
    if (!selected.model) {
      sendSse(res, { type: 'error', message: 'No Ollama models are installed. Pull a chat model and try again.' });
      return;
    }

    const upstream = await ollamaRequest('/api/chat', {
      method: 'POST',
      body: JSON.stringify({
        model: selected.model,
        messages,
        stream: true,
        options: {
          temperature: Number.isFinite(body.temperature)
            ? Math.min(1.5, Math.max(0, body.temperature))
            : 0.7
        },
        keep_alive: '10m'
      })
    });

    if (!upstream.ok) {
      const detail = (await upstream.text()).slice(0, 1200);
      sendSse(res, { type: 'error', message: 'Ollama error (' + upstream.status + '): ' + detail });
      return;
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let replyText = '';
    let finished = false;

    function processOllamaLine(rawLine) {
      const line = rawLine.trim();
      if (!line) return;
      let data;
      try { data = JSON.parse(line); }
      catch { return; }
      if (data.error) {
        sendSse(res, { type: 'error', message: String(data.error) });
        finished = true;
        return;
      }
      const token = data.message && typeof data.message.content === 'string'
        ? data.message.content
        : '';
      if (token) {
        replyText += token;
        sendSse(res, { type: 'token', content: token });
      }
      if (data.done) {
        sendSse(res, {
          type: 'done',
          model: selected.model,
          modelSource: selected.modelSource
        });
        finished = true;
      }
    }

    while (!finished) {
      const chunk = await reader.read();
      if (chunk.done) break;
      buffer += decoder.decode(chunk.value, { stream: true });
      let newline;
      while ((newline = buffer.indexOf('\n')) !== -1) {
        const line = buffer.slice(0, newline);
        buffer = buffer.slice(newline + 1);
        processOllamaLine(line);
        if (finished) break;
      }
    }

    if (!finished) {
      buffer += decoder.decode();
      if (buffer.trim()) processOllamaLine(buffer);
    }
    if (!finished) {
      if (replyText) {
        sendSse(res, { type: 'done', model: selected.model, modelSource: selected.modelSource });
      } else {
        sendSse(res, { type: 'error', message: 'Ollama closed the stream without returning a reply.' });
      }
    }
  } catch (error) {
    sendSse(res, {
      type: 'error',
      message: 'Could not complete the Ollama request: ' + (error.message || String(error))
    });
  } finally {
    clearInterval(heartbeat);
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}

async function handleApi(req, res, pathname) {
  if (pathname === '/api/status' && req.method === 'GET') {
    return json(res, 200, {
      app: 'Holo Local Ollama Assistant',
      modelMode: OLLAMA_MODEL ? 'configured' : 'automatic'
    });
  }

  if (pathname === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, service: 'holo-assistant' });
  }

  if (pathname === '/api/models' && req.method === 'GET') {

    try {
      return json(res, 200, await listModels());
    } catch (error) {
      return json(res, error.status || 502, { detail: error.message });
    }
  }

  if (pathname === '/api/chat' && req.method === 'POST') {

    return handleChat(req, res);
  }

  return json(res, 404, { detail: 'API route not found.' });
}

async function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return json(res, 400, { detail: 'Invalid URL path.' }); }
  if (decoded.includes('\0')) return json(res, 400, { detail: 'Invalid URL path.' });
  const requested = decoded === '/' ? '/index.html' : decoded;
  const filePath = path.resolve(STATIC_DIR, '.' + requested);
  if (!filePath.startsWith(STATIC_DIR + path.sep)) {
    return json(res, 403, { detail: 'Forbidden.' });
  }
  let target = filePath;
  try {
    const stat = await fs.promises.stat(target);
    if (stat.isDirectory()) target = path.join(target, 'index.html');
    const data = await fs.promises.readFile(target);
    const ext = path.extname(target).toLowerCase();
    const frequentlyUpdatedAsset = ['.html', '.js', '.css'].includes(ext);
    res.writeHead(200, {
      'Content-Type': MIME_TYPES[ext] || 'application/octet-stream',
      // Revalidate app code and styles on every page load so desktops do not keep
      // rendering an older avatar bundle after a deployment.
      'Cache-Control': frequentlyUpdatedAsset ? 'no-cache, must-revalidate' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY'
    });
    res.end(data);
  } catch {
    json(res, 404, { detail: 'File not found.' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url.pathname);
      return;
    }
    if (url.pathname === '/vendor/three.module.js') {
      try {
        const threeFile = path.join(ROOT, 'node_modules', 'three', 'build', 'three.module.js');
        const bundle = await fs.promises.readFile(threeFile);
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff'
        });
        res.end(bundle);
      } catch {
        json(res, 503, { detail: 'Three.js is not installed. Run npm install in the Holo project folder.' });
      }
      return;
    }
    if (req.method !== 'GET' && req.method !== 'HEAD') {
      return json(res, 405, { detail: 'Method not allowed.' });
    }
    await serveStatic(req, res, url.pathname);
  } catch (error) {
    if (!res.headersSent) json(res, error.status || 500, { detail: error.message || 'Internal server error.' });
    else res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log('Holo is running at http://localhost:' + PORT);
  console.log('Host bind: ' + HOST + ':' + PORT);
  console.log('Ollama endpoint: ' + OLLAMA_BASE_URL);
  console.log(OLLAMA_MODEL ? 'Model override: ' + OLLAMA_MODEL : 'Model mode: automatic (first installed Ollama model)');
});
