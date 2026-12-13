'use strict';

const { spawn } = require('node:child_process');
const http = require('node:http');
const net = require('node:net');
const vm = require('node:vm');

const wait = ms => new Promise(resolve => setTimeout(resolve, ms));

async function getFreePort() {
  return new Promise((resolve, reject) => {
    const server = net.createServer();
    server.once('error', reject);
    server.listen(0, '127.0.0.1', () => {
      const port = server.address().port;
      server.close(error => error ? reject(error) : resolve(port));
    });
  });
}

async function waitForHealth(baseUrl, child) {
  for (let attempt = 0; attempt < 50; attempt++) {
    if (child.exitCode !== null) throw new Error('Holo server exited before becoming healthy.');
    try {
      const response = await fetch(baseUrl + '/api/health');
      if (response.ok) return;
    } catch {}
    await wait(200);
  }
  throw new Error('Holo server did not become healthy in time.');
}

function createEventReader(response) {
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const pending = [];
  return {
    async next(type, timeoutMs = 5000) {
      const deadline = Date.now() + timeoutMs;
      while (true) {
        const index = pending.findIndex(event => !type || event.type === type);
        if (index >= 0) return pending.splice(index, 1)[0];
        const remaining = deadline - Date.now();
        if (remaining <= 0) throw new Error('Timed out waiting for SSE event: ' + type);
        const result = await Promise.race([
          reader.read(),
          new Promise((_, reject) => setTimeout(() => reject(new Error('Timed out waiting for SSE data.')), remaining))
        ]);
        if (result.done) throw new Error('SSE stream closed before event: ' + type);
        buffer += decoder.decode(result.value, { stream: true });
        let separator;
        while ((separator = buffer.indexOf('\n\n')) !== -1) {
          const block = buffer.slice(0, separator);
          buffer = buffer.slice(separator + 2);
          const dataLines = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
          if (dataLines.length) {
            try { pending.push(JSON.parse(dataLines.join('\n'))); } catch {}
          }
        }
      }
    },
    cancel() { return reader.cancel(); }
  };
}

async function main() {
  const port = await getFreePort();
  let slowUpstreamClosed = false;
  const ollama = http.createServer((req, res) => {
    if (req.url === '/api/tags' && req.method === 'GET') {
      res.writeHead(200, { 'Content-Type': 'application/json' });
      res.end(JSON.stringify({ models: [{ name: 'mock-chat-model:latest' }, { name: 'mock-second-model:latest' }] }));
      return;
    }

    if (req.url === '/api/chat' && req.method === 'POST') {
      let body = '';
      req.setEncoding('utf8');
      req.on('data', chunk => { body += chunk; });
      req.on('end', () => {
        const payload = JSON.parse(body);
        if (payload.stream !== true || !['mock-chat-model:latest', 'mock-second-model:latest'].includes(payload.model)) {
          res.writeHead(400, { 'Content-Type': 'application/json' });
          res.end(JSON.stringify({ error: 'Expected a streamed request using a detected model.' }));
          return;
        }
        const last = payload.messages[payload.messages.length - 1];
        if (last && last.content === 'keep-going') {
          res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
          res.write(JSON.stringify({ message: { content: 'Working ' }, done: false }) + '\n');
          res.on('close', () => { slowUpstreamClosed = true; });
          return;
        }
        res.writeHead(200, { 'Content-Type': 'application/x-ndjson' });
        setTimeout(() => { if (!res.destroyed) res.write(JSON.stringify({ message: { content: 'Hello ' }, done: false }) + '\n'); }, 80);
        setTimeout(() => { if (!res.destroyed) res.write(JSON.stringify({ message: { content: 'from Holo' }, done: false }) + '\n'); }, 160);
        setTimeout(() => {
          if (!res.destroyed) {
            res.write(JSON.stringify({ message: { content: '' }, done: true }) + '\n');
            res.end();
          }
        }, 240);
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
      OLLAMA_BASE_URL: 'http://127.0.0.1:' + ollamaPort,
      OLLAMA_MODEL: ''
    },
    stdio: 'ignore'
  });

  let eventStream;
  try {
    await waitForHealth(baseUrl, child);

    const health = await fetch(baseUrl + '/api/health');
    const healthData = await health.json();
    if (!health.ok || healthData.ok !== true) throw new Error('Health endpoint test failed.');

    const homepage = await fetch(baseUrl + '/');
    const html = await homepage.text();
    if (!homepage.ok || !html.includes('id="avatarCanvas"') || !html.includes('id="modelSelect"')) {
      throw new Error('Redesigned Holo homepage did not load.');
    }
    if (!homepage.headers.get('cache-control')?.includes('no-cache')) {
      throw new Error('Homepage must revalidate current assets.');
    }
    if (!html.includes('href="/c"') || html.includes('id="holoListenBtn"') ||
        html.includes('>History<') || html.includes('>Settings<') || html.includes('>About<')) {
      throw new Error('Main page must link to /c and omit the old in-hologram mic and unused navigation.');
    }
    for (const requiredId of ['holoSpeechBubble', 'holoSpeechText', 'avatarFallback', 'voiceStatus', 'testVoiceBtn']) {
      if (!html.includes('id="' + requiredId + '"')) {
        throw new Error('Main page is missing speech UI element: ' + requiredId);
      }
    }

    const controllerPage = await fetch(baseUrl + '/c');
    const controllerHtml = await controllerPage.text();
    if (!controllerPage.ok || !controllerHtml.includes('id="listenBtn"') ||
        !controllerHtml.includes('id="stopBtn"') || !controllerHtml.includes('VOICE CONSOLE')) {
      throw new Error('Separate /c voice controller page did not load.');
    }
    for (const controlId of ['microphoneSelect', 'enableMicsBtn', 'testMicBtn', 'micMeterFill']) {
      if (!controllerHtml.includes('id="' + controlId + '"')) {
        throw new Error('Bluetooth microphone UI is missing: ' + controlId);
      }
    }

    const micCssResponse = await fetch(baseUrl + '/control.css?v=bluetooth-microphone-1');
    const micCss = await micCssResponse.text();
    if (!micCssResponse.ok || !micCss.includes('.mic-meter-fill') ||
        !micCss.includes('.mic-select')) {
      throw new Error('Bluetooth microphone controls stylesheet did not load.');
    }

    const appResponse = await fetch(baseUrl + '/app.js?v=runtime-resilience-1');
    const appSource = await appResponse.text();
    if (!appResponse.ok || !appSource.includes('violet wireframe human bust') ||
        !appSource.includes('function getAvatarCameraDistance') ||
        appSource.includes('drawHologramFaces') || appSource.includes('holoCopies')) {
      throw new Error('New single-face wireframe avatar implementation is missing or legacy prism renderer remains.');
    }
    for (const feature of [
      'function setHologramSpeech(text)',
      'utterance.onstart',
      'utterance.onend',
      'utterance.onerror',
      'speechSynthesis.speak(utterance)',
      'Do not defer this call',
      'mouth = new THREE.Group()',
      'mouth.scale.y +=',
      'utterance.onboundary',
      "await import('/vendor/three.module.js')",
      "fallback.classList.add('visible')",
      "boot().catch(error =>"
    ]) {
      if (!appSource.includes(feature)) throw new Error('Runtime resilience, speech or lip-sync code is missing: ' + feature);
    }
    if (appSource.startsWith("import * as THREE")) {
      throw new Error('Three.js must load dynamically so its failure cannot stop chat and voice startup.');
    }
    const avatarInitIndex = appSource.indexOf('async function initAvatar()');
    const threeImportIndex = appSource.indexOf("THREE = await import('/vendor/three.module.js')");
    const clockInitIndex = appSource.indexOf('clock = new THREE.Clock()');
    if (avatarInitIndex < 0 || threeImportIndex <= avatarInitIndex || clockInitIndex <= threeImportIndex ||
        appSource.includes('const clock = new THREE.Clock()')) {
      throw new Error('Three.js objects and the animation clock must only be created after the dynamic module import.');
    }

    const displayCssResponse = await fetch(baseUrl + '/style.css?v=runtime-resilience-1');
    const displayCss = await displayCssResponse.text();
    if (!displayCssResponse.ok ||
        !displayCss.includes('.avatar-stage.hologram,') ||
        !displayCss.includes('background:#000000 !important') ||
        !displayCss.includes('.holo-speech-bubble') ||
        !displayCss.includes('.avatar-stage.hologram::before { display:none !important; }') ||
        !displayCss.includes('.avatar-fallback.visible { display:flex; }') ||
        !displayCss.includes('@keyframes fallback-lips')) {
      throw new Error('Pure-black hologram, speech bubble or WebGL-free avatar fallback styles did not load.');
    }

    // Every DOM ID referenced by app.js must exist on the main page, unless
    // the reference is explicitly guarded because it belongs to another page.
    const mainIds = new Set(Array.from(html.matchAll(/\bid="([^"]+)"/g), match => match[1]));
    const referencedIds = new Set(Array.from(appSource.matchAll(/\$\(['"]([^'"]+)['"]\)/g), match => match[1]));
    const missingMainIds = Array.from(referencedIds).filter(id => !mainIds.has(id));
    for (const id of missingMainIds) {
      const guarded = appSource.includes("if ($('" + id + "'))") ||
        appSource.includes("const stopVoiceButton = $('" + id + "')");
      if (!guarded) throw new Error('Main-page script references a missing unguarded element: ' + id);
    }
    if (!appSource.includes("if (stopVoiceButton) stopVoiceButton.addEventListener('click', stopAnswer)")) {
      throw new Error('Optional voice-console button must not block main avatar startup.');
    }

    const controlScript = await fetch(baseUrl + '/control.js?v=bluetooth-microphone-1');
    const controlSource = await controlScript.text();
    if (!controlScript.ok || !controlSource.includes('SpeechRecognition') ||
        !controlSource.includes("fetch('/api/chat'") || !controlSource.includes("'/api/stop'")) {
      throw new Error('Voice controller script is not served or is missing its speech/chat wiring.');
    }
    for (const feature of [
      'navigator.mediaDevices.enumerateDevices',
      'navigator.mediaDevices.getUserMedia',
      'recognition.start(microphoneTrack)',
      'supportsSpeechRecognitionAudioTrack',
      'OverconstrainedError',
      "addEventListener('devicechange'"
    ]) {
      if (!controlSource.includes(feature)) {
        throw new Error('Bluetooth microphone flow is missing: ' + feature);
      }
    }

    const micCoreResponse = await fetch(baseUrl + '/microphone-core.js?v=bluetooth-microphone-1');
    const micCoreSource = await micCoreResponse.text();
    if (!micCoreResponse.ok || !controllerHtml.includes('microphone-core.js')) {
      throw new Error('Microphone compatibility helper did not load on /c.');
    }
    const micSandbox = {};
    vm.runInNewContext(micCoreSource, micSandbox, { filename: 'microphone-core.js' });
    const micTools = micSandbox.HoloMicrophone;
    if (!micTools) throw new Error('Microphone helper did not expose its API.');
    const chrome135 = 'Mozilla/5.0 Chrome/135.0.0.0 Safari/537.36';
    const chrome134 = 'Mozilla/5.0 Chrome/134.0.0.0 Safari/537.36';
    const edge135 = 'Mozilla/5.0 Chrome/135.0.0.0 Safari/537.36 Edg/135.0.0.0';
    const chromeAndroid = 'Mozilla/5.0 (Linux; Android 14) AppleWebKit/537.36 Chrome/140.0.0.0 Mobile Safari/537.36';
    if (!micTools.supportsAudioTrackRecognition(chrome135) ||
        !micTools.supportsAudioTrackRecognition(edge135) ||
        micTools.supportsAudioTrackRecognition(chrome134) ||
        micTools.supportsAudioTrackRecognition(chromeAndroid)) {
      throw new Error('Microphone audio-track browser compatibility checks failed.');
    }
    const defaultConstraints = micTools.getUserMediaConstraints('default');
    const bluetoothConstraints = micTools.getUserMediaConstraints('paired-bluetooth-device');
    if (defaultConstraints.video !== false || defaultConstraints.audio.deviceId ||
        bluetoothConstraints.audio.deviceId.exact !== 'paired-bluetooth-device' ||
        !micTools.isLikelyBluetoothMicrophone('WH-1000XM Wireless Headset')) {
      throw new Error('Selected microphone constraints or Bluetooth device-label detection failed.');
    }

    const three = await fetch(baseUrl + '/vendor/three.module.js');
    const threeText = await three.text();
    if (!three.ok || !three.headers.get('content-type')?.includes('javascript') || threeText.length < 1000) {
      throw new Error('Local Three.js asset test failed.');
    }

    const initialModels = await fetch(baseUrl + '/api/models');
    const initialModelData = await initialModels.json();
    if (!initialModels.ok || initialModelData.model !== 'mock-chat-model:latest' ||
        initialModelData.models.length !== 2) {
      throw new Error('Automatic model discovery test failed.');
    }

    const session = await fetch(baseUrl + '/api/conversation');
    const sessionData = await session.json();
    if (!session.ok || !Array.isArray(sessionData.messages) || sessionData.model !== null) {
      throw new Error('Shared conversation endpoint did not initialize correctly.');
    }

    const saveModel = await fetch(baseUrl + '/api/model', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ model: 'mock-second-model:latest', clientId: 'display-tab' })
    });
    const saveModelData = await saveModel.json();
    if (!saveModel.ok || saveModelData.model !== 'mock-second-model:latest') {
      throw new Error('Shared model selection endpoint failed.');
    }

    const eventsResponse = await fetch(baseUrl + '/api/events?clientId=display-tab');
    if (!eventsResponse.ok || !eventsResponse.headers.get('content-type')?.includes('text/event-stream')) {
      throw new Error('Shared browser event stream did not open.');
    }
    eventStream = createEventReader(eventsResponse);
    await wait(80);

    const chatResponse = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [
          { role: 'system', content: 'You are Holo.' },
          { role: 'user', content: 'Say hello.' }
        ],
        model: 'mock-chat-model:latest',
        clientId: 'voice-tab'
      })
    });
    if (!chatResponse.ok || !chatResponse.headers.get('content-type')?.includes('text/event-stream')) {
      throw new Error('Chat did not return an SSE response.');
    }
    const chatText = await chatResponse.text();
    if (!chatText.includes('Hello ') || !chatText.includes('from Holo') || !chatText.includes('"type":"done"')) {
      throw new Error('Streamed chat content was incomplete.');
    }

    const remoteUser = await eventStream.next('remote-user');
    const remoteAssistant = await eventStream.next('remote-assistant');
    if (remoteUser.content !== 'Say hello.' || !remoteAssistant.content.includes('Hello from Holo') ||
        remoteAssistant.model !== 'mock-chat-model:latest') {
      throw new Error('Voice-console messages were not broadcast to the main display.');
    }

    const savedSession = await fetch(baseUrl + '/api/conversation');
    const savedData = await savedSession.json();
    if (savedData.messages.length < 3 || savedData.model !== 'mock-chat-model:latest') {
      throw new Error('Conversation history or selected model was not shared.');
    }

    const stopIdle = await fetch(baseUrl + '/api/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'display-tab' })
    });
    const stopIdleData = await stopIdle.json();
    if (!stopIdle.ok || stopIdleData.stopped !== false) {
      throw new Error('Idle stop endpoint did not return a safe result.');
    }

    const slowResponse = await fetch(baseUrl + '/api/chat', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'user', content: 'keep-going' }],
        model: 'mock-chat-model:latest',
        clientId: 'voice-tab'
      })
    });
    if (!slowResponse.ok) throw new Error('Could not start the cancellable chat test.');
    await wait(100);
    const stopActive = await fetch(baseUrl + '/api/stop', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ clientId: 'display-tab' })
    });
    const stopActiveData = await stopActive.json();
    const stoppedText = await slowResponse.text();
    if (!stopActive.ok || stopActiveData.stopped !== true || !stoppedText.includes('"type":"stopped"')) {
      throw new Error('STOP did not cancel the upstream Ollama request.');
    }
    for (let attempt = 0; attempt < 20 && !slowUpstreamClosed; attempt++) await wait(50);
    if (!slowUpstreamClosed) throw new Error('Upstream Ollama stream remained open after STOP.');

    const reset = await fetch(baseUrl + '/api/conversation', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        messages: [{ role: 'system', content: 'You are Holo.' }],
        // Use the other client ID so the display stream receives this sync event.
        clientId: 'voice-tab'
      })
    });
    const resetData = await reset.json();
    if (!reset.ok || resetData.messages.length !== 1) throw new Error('Shared session reset failed.');
    await eventStream.next('conversation-sync');

    console.log('Holo homepage, /c voice controller, shared session, streaming, and upstream STOP smoke tests passed.');
  } finally {
    if (eventStream) await eventStream.cancel().catch(() => {});
    child.kill();
    await new Promise(resolve => ollama.close(resolve));
  }
}

main().catch(error => {
  console.error(error);
  process.exitCode = 1;
});
