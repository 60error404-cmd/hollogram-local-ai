'use strict';

const { spawn } = require('node:child_process');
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
  const baseUrl = 'http://127.0.0.1:' + port;
  const child = spawn(process.execPath, ['server.js'], {
    cwd: process.cwd(),
    env: {
      ...process.env,
      HOST: '127.0.0.1',
      PORT: String(port),
      APP_PASSWORD: 'holo-test-password',
      SESSION_SECRET: 'holo-test-session-secret',
      OLLAMA_BASE_URL: 'http://127.0.0.1:1'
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

    const missingOllama = await fetch(baseUrl + '/api/models', { headers: { Cookie: cookie } });
    if (missingOllama.status !== 503) throw new Error('Unavailable Ollama endpoint was not handled cleanly.');

    console.log('Holo server smoke tests passed.');
  } finally {
    child.kill();
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
