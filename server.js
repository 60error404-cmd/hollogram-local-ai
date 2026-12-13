'use strict';

const fs = require('node:fs');
const http = require('node:http');
const path = require('node:path');
const { Agent, fetch: ollamaFetch } = require('undici');

const ROOT = __dirname;
const STATIC_DIR = path.join(ROOT, 'static');
const eventClients = new Set();
let sharedConversation = [];
let sharedModel = null;
let activeChatController = null;
let activeChatClientId = null;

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

function validateMessages(input) {
  if (!Array.isArray(input) || input.length < 1 || input.length > 40) {
    throw Object.assign(new Error('Send between 1 and 40 chat messages.'), { status: 400 });
  }
  const messages = [];
  for (const message of input) {
    if (!message || !['system', 'user', 'assistant'].includes(message.role) ||
        typeof message.content !== 'string' || !message.content.trim() || message.content.length > 20000) {
      throw Object.assign(new Error('A chat message has an invalid role or content.'), { status: 400 });
    }
    messages.push({ role: message.role, content: message.content });
  }
  return messages;
}

function trimConversation(messages) {
  if (messages.length <= 40) return messages;
  const system = messages.find(message => message.role === 'system');
  const rest = messages.filter(message => message.role !== 'system').slice(-39);
  return system ? [system, ...rest] : rest;
}

function writeEvent(res, event) {
  if (!res.destroyed && !res.writableEnded) {
    res.write('data: ' + JSON.stringify(event) + '\n\n');
  }
}

function broadcastEvent(event) {
  const payload = { ...event, timestamp: Date.now() };
  for (const client of eventClients) {
    if (payload.clientId && client.clientId === payload.clientId) continue;
    writeEvent(client.res, payload);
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
  } catch {
    throw Object.assign(new Error(
      'Cannot reach Ollama at ' + OLLAMA_BASE_URL + '. Check OLLAMA_BASE_URL and make sure the Ollama service is running.'
    ), { status: 503 });
  }
  if (!response.ok) {
    const detail = (await response.text()).slice(0, 600);
    throw Object.assign(new Error('Ollama returned HTTP ' + response.status + ': ' + detail), { status: 502 });
  }
  const data = await response.json();
  const models = Array.isArray(data.models)
    ? data.models.map(item => item && item.name).filter(Boolean)
    : [];
  const configuredModelAvailable = Boolean(OLLAMA_MODEL && models.includes(OLLAMA_MODEL));
  const model = configuredModelAvailable ? OLLAMA_MODEL : (models[0] || null);
  return {
    models,
    model,
    modelSource: configuredModelAvailable ? 'configured' : 'auto',
    configurationWarning: OLLAMA_MODEL && !configuredModelAvailable
      ? 'OLLAMA_MODEL is not installed. Holo selected the first available model instead.'
      : null
  };
}

async function handleEvents(req, res, url) {
  const clientId = String(url.searchParams.get('clientId') || '').slice(0, 100);
  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no'
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(': Holo event stream connected\n\n');
  const client = { res, clientId };
  eventClients.add(client);
  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n');
  }, 15000);
  res.on('close', () => {
    clearInterval(heartbeat);
    eventClients.delete(client);
  });
}

async function handleConversation(req, res) {
  if (req.method === 'GET') {
    return json(res, 200, { messages: sharedConversation, model: sharedModel });
  }
  if (req.method === 'POST') {
    const body = await readJson(req);
    const messages = validateMessages(body.messages);
    sharedConversation = trimConversation(messages);
    if (typeof body.model === 'string' && body.model) sharedModel = body.model;
    broadcastEvent({
      type: 'conversation-sync',
      messages: sharedConversation,
      model: sharedModel,
      clientId: String(body.clientId || '').slice(0, 100)
    });
    return json(res, 200, { ok: true, messages: sharedConversation });
  }
  return json(res, 405, { detail: 'Method not allowed.' });
}

async function handleStop(req, res) {
  if (req.method !== 'POST') return json(res, 405, { detail: 'Method not allowed.' });
  const body = await readJson(req).catch(() => ({}));
  const clientId = String(body.clientId || '').slice(0, 100);
  const wasActive = Boolean(activeChatController);
  if (activeChatController) {
    activeChatController.stopRequested = true;
    activeChatController.abort();
  }
  if (wasActive) broadcastEvent({ type: 'remote-stopped', clientId });
  return json(res, 200, { ok: true, stopped: wasActive });
}

async function handleChat(req, res) {
  const body = await readJson(req);
  const messages = validateMessages(body.messages);
  const clientId = String(body.clientId || '').slice(0, 100);

  if (activeChatController) {
    return json(res, 409, { detail: 'Holo is already answering. Stop the current answer before sending another message.' });
  }

  const controller = new AbortController();
  activeChatController = controller;
  activeChatClientId = clientId;

  res.writeHead(200, {
    'Content-Type': 'text/event-stream; charset=utf-8',
    'Cache-Control': 'no-cache, no-transform',
    'Connection': 'keep-alive',
    'X-Accel-Buffering': 'no',
    'X-Content-Type-Options': 'nosniff'
  });
  if (typeof res.flushHeaders === 'function') res.flushHeaders();
  res.write(': Holo is waiting for Ollama\n\n');

  let replyText = '';
  let selectedModel = null;
  let modelSource = 'auto';
  let completed = false;

  const latestUser = [...messages].reverse().find(message => message.role === 'user');
  sharedConversation = trimConversation(messages);
  if (latestUser) {
    broadcastEvent({ type: 'remote-user', content: latestUser.content, clientId });
  }

  const heartbeat = setInterval(() => {
    if (!res.destroyed && !res.writableEnded) res.write(': keep-alive\n\n');
  }, 10000);

  res.on('close', () => {
    if (!res.writableEnded) {
      controller.abort();
    }
  });

  try {
    const selected = await listModels();
    selectedModel = body.model || selected.model;
    if (!selectedModel || !selected.models.length) {
      throw new Error('No Ollama models are installed. Pull a chat model and try again.');
    }
    if (!selected.models.includes(selectedModel)) {
      throw Object.assign(new Error('The selected model is not installed. Refresh the model list and choose an available model.'), { status: 400 });
    }
    modelSource = selectedModel === OLLAMA_MODEL ? 'configured' : 'selected';
    sharedModel = selectedModel;

    const upstream = await ollamaRequest('/api/chat', {
      method: 'POST',
      signal: controller.signal,
      body: JSON.stringify({
        model: selectedModel,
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
      throw new Error('Ollama error (' + upstream.status + '): ' + detail);
    }

    const reader = upstream.body.getReader();
    const decoder = new TextDecoder();
    let buffer = '';
    let finished = false;

    function processOllamaLine(rawLine) {
      const line = rawLine.trim();
      if (!line) return;
      let data;
      try { data = JSON.parse(line); }
      catch { return; }
      if (data.error) throw new Error(String(data.error));
      const token = data.message && typeof data.message.content === 'string'
        ? data.message.content
        : '';
      if (token) {
        replyText += token;
        writeEvent(res, { type: 'token', content: token });
      }
      if (data.done) finished = true;
    }

    while (!finished && !controller.signal.aborted) {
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

    if (!finished && !controller.signal.aborted) {
      buffer += decoder.decode();
      if (buffer.trim()) processOllamaLine(buffer);
    }
    if (finished) await reader.cancel().catch(() => {});

    if (controller.signal.aborted) {
      writeEvent(res, { type: 'stopped' });
      if (!controller.stopRequested) broadcastEvent({ type: 'remote-stopped', clientId });
    } else if (replyText) {
      completed = true;
      sharedConversation = trimConversation([...messages, { role: 'assistant', content: replyText }]);
      writeEvent(res, { type: 'done', model: selectedModel, modelSource });
      broadcastEvent({ type: 'remote-assistant', content: replyText, model: selectedModel, clientId });
    } else if (!finished) {
      throw new Error('Ollama closed the stream without returning a reply.');
    } else {
      completed = true;
      sharedConversation = trimConversation([...messages, { role: 'assistant', content: '' }]);
      writeEvent(res, { type: 'done', model: selectedModel, modelSource });
      broadcastEvent({ type: 'remote-assistant', content: '', model: selectedModel, clientId });
    }
  } catch (error) {
    if (controller.signal.aborted) {
      writeEvent(res, { type: 'stopped' });
      if (!controller.stopRequested) broadcastEvent({ type: 'remote-stopped', clientId });
    } else {
      const message = error.message || String(error);
      writeEvent(res, { type: 'error', message });
      broadcastEvent({ type: 'remote-error', message, clientId });
    }
  } finally {
    clearInterval(heartbeat);
    if (activeChatController === controller) {
      activeChatController = null;
      activeChatClientId = null;
    }
    if (!res.destroyed && !res.writableEnded) res.end();
  }
}

async function handleModel(req, res) {
  if (req.method !== 'POST') return json(res, 405, { detail: 'Method not allowed.' });
  const body = await readJson(req);
  const model = typeof body.model === 'string' ? body.model.trim() : '';
  if (!model) return json(res, 400, { detail: 'Choose an installed Ollama model.' });
  const available = await listModels();
  if (!available.models.includes(model)) {
    return json(res, 400, { detail: 'The selected model is not installed. Refresh the model list and try again.' });
  }
  sharedModel = model;
  const clientId = String(body.clientId || '').slice(0, 100);
  broadcastEvent({ type: 'model-sync', model, clientId });
  return json(res, 200, { ok: true, model });
}

async function handleApi(req, res, url) {
  const pathname = url.pathname;
  if (pathname === '/api/status' && req.method === 'GET') {
    return json(res, 200, {
      app: 'Holo Local Ollama Assistant',
      modelMode: OLLAMA_MODEL ? 'configured' : 'automatic',
      controllerPath: '/c'
    });
  }
  if (pathname === '/api/health' && req.method === 'GET') {
    return json(res, 200, { ok: true, service: 'holo-assistant' });
  }
  if (pathname === '/api/events' && req.method === 'GET') return handleEvents(req, res, url);
  if (pathname === '/api/conversation') return handleConversation(req, res);
  if (pathname === '/api/model') return handleModel(req, res);
  if (pathname === '/api/stop') return handleStop(req, res);
  if (pathname === '/api/models' && req.method === 'GET') {
    try {
      return json(res, 200, await listModels());
    } catch (error) {
      return json(res, error.status || 502, { detail: error.message });
    }
  }
  if (pathname === '/api/chat' && req.method === 'POST') return handleChat(req, res);
  return json(res, 404, { detail: 'API route not found.' });
}

async function serveStatic(req, res, pathname) {
  let decoded;
  try { decoded = decodeURIComponent(pathname); }
  catch { return json(res, 400, { detail: 'Invalid URL path.' }); }
  if (decoded.includes('\0')) return json(res, 400, { detail: 'Invalid URL path.' });
  let requested = decoded === '/' ? '/index.html' : decoded;
  if (requested === '/c' || requested === '/c/') requested = '/control.html';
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
      'Cache-Control': frequentlyUpdatedAsset ? 'no-cache, must-revalidate' : 'public, max-age=3600',
      'X-Content-Type-Options': 'nosniff',
      'Referrer-Policy': 'strict-origin-when-cross-origin',
      'X-Frame-Options': 'DENY'
    });
    if (req.method === 'HEAD') res.end();
    else res.end(data);
  } catch {
    json(res, 404, { detail: 'File not found.' });
  }
}

const server = http.createServer(async (req, res) => {
  try {
    const url = new URL(req.url, 'http://' + (req.headers.host || 'localhost'));
    if (url.pathname.startsWith('/api/')) {
      await handleApi(req, res, url);
      return;
    }
    if (url.pathname === '/vendor/three.module.js' && (req.method === 'GET' || req.method === 'HEAD')) {
      try {
        const threeFile = path.join(ROOT, 'node_modules', 'three', 'build', 'three.module.js');
        const bundle = await fs.promises.readFile(threeFile);
        res.writeHead(200, {
          'Content-Type': 'text/javascript; charset=utf-8',
          'Cache-Control': 'public, max-age=86400',
          'X-Content-Type-Options': 'nosniff'
        });
        if (req.method === 'HEAD') res.end();
        else res.end(bundle);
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
    else if (!res.destroyed) res.destroy();
  }
});

server.listen(PORT, HOST, () => {
  console.log('Holo is running at http://localhost:' + PORT);
  console.log('Voice controller: http://localhost:' + PORT + '/c');
  console.log('Host bind: ' + HOST + ':' + PORT);
  console.log('Ollama endpoint: ' + OLLAMA_BASE_URL);
  console.log(OLLAMA_MODEL ? 'Model preference: ' + OLLAMA_MODEL : 'Model mode: automatic (first installed Ollama model)');
});
