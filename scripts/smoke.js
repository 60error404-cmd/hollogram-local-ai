'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');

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
    if (!homepage.headers.get('cache-control')?.includes('no-cache')) {
      throw new Error('Homepage must revalidate so clients receive current app assets.');
    }
    if (!html.includes('/app.js?v=holo-responsive-cross-7') || !html.includes('/style.css?v=holo-responsive-cross-7')) {
      throw new Error('Homepage is missing the current versioned app assets.');
    }

    if (!html.includes('id="holoListenBtn"') || !html.includes('id="holoExitBtn"')) throw new Error('Standalone hologram corner controls are missing.');
    if (html.includes('id="holoListenBtn" class="holo-listen-btn"')) throw new Error('Legacy bar-based listen control is still present.');

    const appScript = await fetch(baseUrl + '/app.js?v=holo-responsive-cross-7');
    const appSource = await appScript.text();
    if (!appScript.ok || !appScript.headers.get('cache-control')?.includes('no-cache')) {
      throw new Error('App script is not configured for cache revalidation.');
    }
    if (!appSource.includes('Procedural holographic android') || !appSource.includes('function prepareSpeechText') ||
        !appSource.includes('function syncHoloListenButton') || !appSource.includes('function drawHologramFaces') ||
        !appSource.includes('function getHologramLayout(width, height)') ||
        !appSource.includes('recognition.start();') || !appSource.includes("$('holoExitBtn').addEventListener('click'")) {
      throw new Error('Current avatar, speech cleanup, aspect-safe hologram renderer, or corner controls are missing.');
    }

    const style = await fetch(baseUrl + '/style.css?v=holo-responsive-cross-7');
    const styleText = await style.text();
    if (!style.ok || !styleText.includes('.avatar-stage.hologram .stage-controls { display:none !important; }') ||
        !styleText.includes('.holo-listen-btn {') || !styleText.includes('.holo-exit-btn {')) {
      throw new Error('Hologram bar hiding or corner control styles are missing.');
    }

    if (!appSource.includes('function getHologramLayout(width, height)')) {
      throw new Error('Responsive aspect-ratio layout helper is missing.');
    }

    const layoutStart = appSource.indexOf('function getHologramLayout(width, height) {');
    const layoutEnd = appSource.indexOf(String.fromCharCode(10) + '}', layoutStart);
    if (layoutStart < 0 || layoutEnd < 0) throw new Error('Responsive hologram layout function is missing.');
    const layoutFunction = appSource.slice(layoutStart, layoutEnd + 2);
    const getHologramLayout = vm.runInNewContext(layoutFunction + '; getHologramLayout');
    const testViewports = [
      [320, 568], [360, 800], [390, 844], [430, 932],
      [600, 960], [768, 1024], [1024, 768], [1280, 800],
      [1365, 768], [1920, 1080], [2560, 1080], [3440, 1440]
    ];
    for (const [width, height] of testViewports) {
      const layout = getHologramLayout(width, height);
      const faces = Object.values(layout.faces);
      for (const face of faces) {
        if (face.left < -0.01 || face.top < -0.01 ||
            face.left + face.width > width + 0.01 ||
            face.top + face.height > height + 0.01) {
          throw new Error('A hologram face overflows the screen at ' + width + 'x' + height + '.');
        }
      }
      for (let i = 0; i < faces.length; i++) {
        for (let j = i + 1; j < faces.length; j++) {
          const a = faces[i], b = faces[j];
          const overlapX = Math.min(a.left + a.width, b.left + b.width) - Math.max(a.left, b.left);
          const overlapY = Math.min(a.top + a.height, b.top + b.height) - Math.max(a.top, b.top);
          if (overlapX > 0.5 && overlapY > 0.5) {
            throw new Error('Hologram faces overlap at ' + width + 'x' + height + '.');
          }
        }
      }
      const top = layout.faces['holo-top'];
      const left = layout.faces['holo-left'];
      if (Math.abs(top.width / top.height - width / height) > 0.001 ||
          Math.abs(left.width / left.height - height / width) > 0.001) {
        throw new Error('Hologram reflections are distorted at ' + width + 'x' + height + '.');
      }
    }

    const status = await fetch(baseUrl + '/api/status');
    const statusData = await status.json();
    if (!status.ok || statusData.modelMode !== 'automatic') throw new Error('Open status endpoint test failed.');

    const three = await fetch(baseUrl + '/vendor/three.module.js');
    const threeText = await three.text();
    if (!three.ok || !three.headers.get('content-type')?.includes('javascript') || threeText.length < 1000) {
      throw new Error('Local Three.js asset test failed.');
    }

    const models = await fetch(baseUrl + '/api/models');
    const modelData = await models.json();
    if (!models.ok || modelData.model !== 'mock-chat-model:latest') {
      throw new Error('Automatic model discovery test failed.');
    }

    const chatResponse = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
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
