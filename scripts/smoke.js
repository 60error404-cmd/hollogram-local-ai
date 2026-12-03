'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const address = server.address();
      const port = address.port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, child) {
  for (let attempt = 0; attempt < 40; attempt++) {
    if (child.exitCode !== null) throw new Error('Holo server exited before becoming healthy.');
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) return;
    } catch {}
    await new Promise(resolve => setTimeout(resolve, 250));
  }
  throw new Error('Holo server did not become healthy in time.');
}

async function main() {
  const port = await getFreePort();
  const ollama = http.createServer((req, res) => {
    if (req.url === '/api/tags' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'mock-chat-model:latest' }] }));
      return;
    }

    if (req.url === '/api/chat' && req.method === 'POST') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const payload = JSON.parse(body);
        if (payload.stream !== true || payload.model !== 'mock-chat-model:latest') {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Expected a streamed request using the detected model.' }));
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        setTimeout(() => res.write(JSON.stringify({ message: { content: 'Hello ' }, done: false }) + '\n'), 250);
        setTimeout(() => res.write(JSON.stringify({ message: { content: 'from Holo' }, done: false }) + '\n'), 500);
        setTimeout(() => {
          res.write(JSON.stringify({ message: { content: '' }, done: true }) + '\n');
          res.end();
        }, 750);
      });
      return;
    }

    res.writeHead(404);
    res.end();
  });

  await new Promise((resolve, reject) => {
    ollama.once('error', reject);
    ollama.listen(0, '127.0.0.1', resolve);
  });

  const ollamaPort = ollama.address().port;
  const baseUrl = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      APP_PASSWORD: 'holo-test-password',
      SESSION_SECRET: 'holo-test-session-secret',
      OLLAMA_BASE_URL: 'http://127.0.0.1:' + ollamaPort
    },
    stdio: 'ignore'
  });

  try {
    await waitForHealth(baseUrl, child);

    const health = await fetch(baseUrl + '/api/health');
    const healthData = await health.json();
    if (!health.ok || healthData.ok !== true) throw new Error('Health endpoint test failed.');

    const homepage = await fetch(baseUrl + '/');
    const html = await homepage.text();
    if (!homepage.ok || !html.includes('activeModel')) throw new Error('Homepage test failed.');

    const unauthorized = await fetch(baseUrl + '/api/models');
    if (unauthorized.status !== 401) throw new Error('Protected model endpoint did not require login.');

    const login = await fetch(baseUrl + '/api/login', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ password: 'holo-test-password' })
    });
    const loginData = await login.json();
    const setCookie = login.headers.get('set-cookie') || '';
    const cookie = setCookie.split(';')[0];
    if (!login.ok || loginData.ok !== true || !cookie) throw new Error('Login test failed.');

    const status = await fetch(baseUrl + '/api/status', { headers: { Cookie: cookie } });
    const statusData = await status.json();
    if (!status.ok || statusData.authenticated !== true) throw new Error('Authenticated session test failed.');

    const three = await fetch(baseUrl + '/vendor/three.module.js');
    const threeText = await three.text();
    if (!three.ok || !three.headers.get('content-type')?.includes('javascript') || threeText.length < 1000) {
      throw new Error('Local Three.js asset test failed.');
    }

    const models = await fetch(baseUrl + '/api/models', { headers: { Cookie: cookie } });
    const modelData = await models.json();
    if (!models.ok || modelData.model !== 'mock-chat-model:latest') {
      throw new Error('Automatic model discovery test failed.');
    }

    const chatResponse = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', Cookie: cookie },
      body: JSON.stringify({ messages: [{ role: 'user', content: 'Say hello.' }] })
    });
    if (!chatResponse.ok || !chatResponse.headers.get('content-type')?.includes('text/event-stream')) {
      throw new Error('Chat did not return a streaming response.');
    }
    const chatText = await chatResponse.text();
    if (!chatText.includes('Hello ') || !chatText.includes('from Holo') || !chatText.includes('"type":"done"')) {
      throw new Error('Streamed chat content was incomplete.');
    }

    console.log('Holo server and streamed Ollama chat smoke tests passed.');
  } finally {
    child.kill();
    await new Promise(resolve => ollama.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
