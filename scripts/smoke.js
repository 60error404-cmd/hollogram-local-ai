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
    if (!html.includes('/app.js?v=holo-live-transcript-stop-10') || !html.includes('/style.css?v=holo-live-transcript-stop-10')) {
      throw new Error('Homepage is missing the current versioned app assets.');
    }

    if (!html.includes('id="holoListenBtn"') || !html.includes('id="holoExitBtn"') ||
        !html.includes('id="holoStopBtn"') || !html.includes('id="chatStopBtn"')) throw new Error('Hologram/chat controls are missing.');
    if (html.includes('id="holoListenBtn" class="holo-listen-btn"')) throw new Error('Legacy bar-based listen control is still present.');

    const appScript = await fetch(baseUrl + '/app.js?v=holo-live-transcript-stop-10');
    const appSource = await appScript.text();
    if (!appScript.ok || !appScript.headers.get('cache-control')?.includes('no-cache')) {
      throw new Error('App script is not configured for cache revalidation.');
    }
    if (!appSource.includes('Procedural holographic android') || !appSource.includes('function prepareSpeechText') ||
        !appSource.includes('function updateLiveTranscript(text)') || !appSource.includes('function commitLiveTranscript(text)') ||
        !appSource.includes('function stopAnswer()') || !appSource.includes("$('chatStopBtn').addEventListener('click', stopAnswer)") ||
        !appSource.includes("$('holoStopBtn').addEventListener('click', stopAnswer)") || !appSource.includes("$('stopVoiceBtn').addEventListener('click', stopAnswer)") ||
        !appSource.includes('requestController.signal') ||
        !appSource.includes('function syncHoloListenButton') || !appSource.includes('function drawHologramFaces') ||
        !appSource.includes('function getHologramLayout(width, height)') ||
        !appSource.includes('recognition.start();') || !appSource.includes("$('holoExitBtn').addEventListener('click'")) {
      throw new Error('Current avatar, speech cleanup, aspect-safe hologram renderer, or corner controls are missing.');
    }

    const style = await fetch(baseUrl + '/style.css?v=holo-live-transcript-stop-10');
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

    if (!html.includes('id="testVoiceBtn"') || !html.includes('id="chatStopBtn"') || !html.includes('id="holoStopBtn"') ||
        !appSource.includes("function normalizeAssistantReply(reply, userMessage)") ||
        !appSource.includes("function splitSpeechIntoChunks(text, maxLength = 180)") ||
        !appSource.includes("speechSynthesis.resume()")) {
      throw new Error('Voice test control, echo/greeting cleanup, or mobile TTS recovery is missing.');
    }

    const normalizerNames = ['isDirectGreeting', 'normalizeAssistantReply', 'splitSpeechIntoChunks', 'getHologramCameraDistance'];
    const extracted = normalizerNames.map(name => {
      const start = appSource.indexOf('function ' + name + '(');
      const end = appSource.indexOf(String.fromCharCode(10) + '}', start);
      if (start < 0 || end < 0) throw new Error('Missing testable helper: ' + name);
      return appSource.slice(start, end + 2);
    });
    const helpers = vm.runInNewContext(extracted.join(String.fromCharCode(10)) +
      '; ({isDirectGreeting, normalizeAssistantReply, splitSpeechIntoChunks, getHologramCameraDistance})');

    const cameraDistance = helpers.getHologramCameraDistance;
    for (const [width, height] of testViewports) {
      const aspect = width / height;
      const fov = 31 * Math.PI / 180;
      const distance = cameraDistance(aspect, 31);
      const visibleHalfHeight = distance * Math.tan(fov / 2);
      const visibleHalfWidth = visibleHalfHeight * aspect;
      if (visibleHalfWidth < 1.48 - 0.001 || visibleHalfHeight < 2.2 - 0.001) {
        throw new Error('Avatar framing clips on ' + width + 'x' + height + '.');
      }
    }

    const noGreeting = helpers.normalizeAssistantReply('Hello! The answer is 42.', 'What is the answer?');
    if (['hello ', 'hi ', 'hey '].some(prefix => noGreeting.toLowerCase().startsWith(prefix))) throw new Error('Assistant greeting was not removed from a non-greeting answer.');
    const greetingAllowed = helpers.normalizeAssistantReply('Hello! What can I help you with?', 'Hello');
    if (!['hello', 'hi', 'hey'].some(prefix => greetingAllowed.toLowerCase().startsWith(prefix))) throw new Error('A direct user greeting should receive a greeting.');
    const echoed = helpers.normalizeAssistantReply('What is your name?', 'What is your name?');
    if (echoed === 'What is your name?') throw new Error('The assistant echoed the user message instead of answering.');
    const chunks = helpers.splitSpeechIntoChunks('This is a test sentence. '.repeat(30), 180);
    if (chunks.length < 2 || chunks.some(chunk => chunk.length > 180)) {
      throw new Error('Long speech output is not split into mobile-safe chunks.');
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
