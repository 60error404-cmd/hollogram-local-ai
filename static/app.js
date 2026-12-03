import * as THREE from '/vendor/three.module.js';

const $ = id => document.getElementById(id);
const stage = $('avatarStage');
const canvas = $('avatarCanvas');
const holoCopies = [...document.querySelectorAll('.holo-copy')];
const loginScreen = $('loginScreen');
const appShell = $('appShell');
const activeModel = $('activeModel');
const messagesEl = $('chatMessages');
const input = $('messageInput');

let conversation = [{ role: 'system', content: 'You are Holo, a friendly, warm, helpful voice assistant. Speak naturally and conversationally. Keep spoken replies clear and concise unless the user asks for detail.' }];
let busy = false;
let listening = false;
let speaking = false;
let mode = '3d';
let expression = 'neutral';
let recognition = null;
let voices = [];
let renderer, scene, camera, head, torso, mouth;
let eyes = [], brows = [];
const clock = new THREE.Clock();

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (response.status === 401 && path !== '/api/login') {
    appShell.classList.add('hidden');
    loginScreen.classList.remove('hidden');
    throw new Error('Session expired. Unlock Holo again.');
  }
  if (!response.ok) throw new Error(data.detail || `Request failed (${response.status})`);
  return data;
}

function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3200);
}

async function boot() {
  try {
    const state = await api('/api/status');
    if (state.authenticated) await unlock();
    else loginScreen.classList.remove('hidden');
  } catch (error) {
    loginScreen.classList.remove('hidden');
    $('loginError').textContent = error.message;
  }
}
$('loginForm').addEventListener('submit', async event => {
  event.preventDefault();
  $('loginError').textContent = '';
  try {
    await api('/api/login', { method: 'POST', body: JSON.stringify({ password: $('passwordInput').value }) });
    $('passwordInput').value = '';
    await unlock();
  } catch (error) { $('loginError').textContent = error.message; }
});

async function unlock() {
  loginScreen.classList.add('hidden');
  appShell.classList.remove('hidden');
  try {
    const data = await api('/api/models');
    activeModel.textContent = data.model
      ? data.model + (data.modelSource === 'auto' ? ' · AUTO' : ' · CONFIG')
      : 'NO MODEL FOUND';
    $('connectionLabel').textContent = data.model ? 'Ollama connected' : 'No Ollama models';
  } catch (error) {
    activeModel.textContent = 'OLLAMA OFFLINE';
    $('connectionLabel').textContent = 'Ollama offline';
    toast(error.message);
  }
  initSpeech();
  if (!renderer) initAvatar();
}
$('logoutBtn').addEventListener('click', async () => {
  stopSpeech();
  stopListening();
  try { await api('/api/logout', { method: 'POST' }); } catch {}
  appShell.classList.add('hidden');
  loginScreen.classList.remove('hidden');
});

function addMessage(role, text) {
  const row = document.createElement('div');
  row.className = `message-row ${role}`;
  const content = document.createElement('div');
  content.className = 'message-content';
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = role === 'user' ? 'YOU' : 'HOLO';
  const p = document.createElement('p');
  p.textContent = text;
  content.append(meta, p);
  if (role === 'assistant') {
    const badge = document.createElement('div');
    badge.className = 'mini-avatar';
    badge.textContent = 'H';
    row.append(badge, content);
  } else row.append(content);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
}

async function streamChat(messages, onToken) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, temperature: 0.7 })
  });
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    throw new Error(data.detail || 'Chat request failed (' + response.status + ').');
  }
  if (!response.body) throw new Error('This browser cannot read streamed replies.');

  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const result = { reply: '', model: null, modelSource: 'auto', done: false };

  function processEvent(block) {
    const dataLines = block.split(/\\r?\\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim());
    if (!dataLines.length) return;
    const event = JSON.parse(dataLines.join('\\n'));
    if (event.type === 'token') {
      result.reply += event.content || '';
      onToken(event.content || '');
    } else if (event.type === 'done') {
      result.model = event.model || result.model;
      result.modelSource = event.modelSource || result.modelSource;
      result.done = true;
    } else if (event.type === 'error') {
      throw new Error(event.message || 'Ollama returned an error.');
    }
  }

  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let separator;
    while ((separator = buffer.indexOf('\\n\\n')) !== -1) {
      const eventBlock = buffer.slice(0, separator).replace(/\\r$/, '');
      buffer = buffer.slice(separator + 2);
      if (eventBlock.trim() && !eventBlock.trim().startsWith(':')) processEvent(eventBlock);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim() && !buffer.trim().startsWith(':')) processEvent(buffer);
  if (!result.done) throw new Error('The connection closed before Ollama finished replying.');
  return result;
}

async function sendMessage(text) {
  const clean = text.trim();
  if (!clean || busy) return;
  addMessage('user', clean);
  conversation.push({ role: 'user', content: clean });
  if (conversation.length > 25) conversation = [conversation[0], ...conversation.slice(-24)];
  input.value = '';
  resizeInput();
  busy = true;
  $('sendBtn').disabled = true;
  $('thinkingBar').classList.remove('hidden');
  setExpression('thinking');
  addMessage('assistant', '');
  const replyElement = messagesEl.lastElementChild.querySelector('p');
  try {
    const result = await streamChat(conversation.slice(-24), token => {
      replyElement.textContent += token;
      messagesEl.scrollTop = messagesEl.scrollHeight;
    });
    if (result.model) activeModel.textContent = result.model + (result.modelSource === 'auto' ? ' · AUTO' : ' · CONFIG');
    conversation.push({ role: 'assistant', content: result.reply });
    setExpression('happy');
    if ($('speakReplies').checked) speak(result.reply);
    else setTimeout(() => setExpression('neutral'), 1000);
  } catch (error) {
    replyElement.textContent = 'I could not complete the Ollama request: ' + error.message;
    setExpression('concerned');
    toast(error.message);
  } finally {
    busy = false;
    $('sendBtn').disabled = false;
    $('thinkingBar').classList.add('hidden');
  }
}
$('chatForm').addEventListener('submit', event => {
  event.preventDefault();
  sendMessage(input.value);
});
input.addEventListener('keydown', event => {
  if (event.key === 'Enter' && !event.shiftKey) {
    event.preventDefault();
    $('chatForm').requestSubmit();
  }
});
input.addEventListener('input', resizeInput);
function resizeInput() {
  input.style.height = 'auto';
  input.style.height = Math.min(input.scrollHeight, 110) + 'px';
}
$('clearBtn').addEventListener('click', () => {
  conversation = [conversation[0]];
  messagesEl.innerHTML = '';
  const welcome = document.createElement('div');
  welcome.className = 'welcome-message';
  welcome.innerHTML = '<div class="mini-avatar">H</div><div class="message-content"><div class="message-meta">HOLO</div><p>Fresh start. What would you like to talk about?</p></div>';
  messagesEl.append(welcome);
  stopSpeech();
  setExpression('neutral');
});

// Browser voice input/output. Chrome on Android is recommended for speech recognition.
function initSpeech() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.onstart = () => {
      listening = true;
      $('micBtn').classList.add('listening');
      $('micLabel').textContent = 'LISTENING…';
      $('avatarState').textContent = 'Listening to you';
      setExpression('listening');
    };
    recognition.onresult = event => {
      let finalText = '', interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        if (event.results[i].isFinal) finalText += event.results[i][0].transcript;
        else interim += event.results[i][0].transcript;
      }
      if (interim) $('micLabel').textContent = interim.slice(0, 25).toUpperCase();
      if (finalText.trim()) voiceCommand(finalText.trim());
    };
    recognition.onerror = event => {
      if (!['no-speech', 'aborted'].includes(event.error)) toast('Microphone: ' + event.error);
      stopListening();
    };
    recognition.onend = () => {
      listening = false;
      $('micBtn').classList.remove('listening');
      $('micLabel').textContent = 'TAP TO SPEAK';
      if (!speaking) {
        $('avatarState').textContent = 'Ready to talk';
        if (expression === 'listening') setExpression('neutral');
      }
    };
  } else {
    $('micBtn').disabled = true;
    $('micLabel').textContent = 'VOICE NOT SUPPORTED';
    toast('Speech recognition is not supported in this browser. Text chat still works.');
  }
  loadVoices();
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
}
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices();
  const select = $('voiceSelect');
  const selected = select.value;
  select.innerHTML = '<option value="">System voice</option>';
  voices.forEach((voice, i) => select.add(new Option(`${voice.name} · ${voice.lang}`, String(i))));
  if (selected) select.value = selected;
}
$('micBtn').addEventListener('click', () => {
  if (!recognition) return toast('Speech recognition is unavailable in this browser.');
  if (listening) stopListening();
  else {
    stopSpeech();
    try { recognition.start(); } catch { toast('Microphone is busy. Try again.'); }
  }
});
function stopListening() {
  if (recognition && listening) {
    try { recognition.stop(); } catch {}
  }
  listening = false;
  $('micBtn').classList.remove('listening');
  $('micLabel').textContent = 'TAP TO SPEAK';
}
function voiceCommand(text) {
  const command = text.toLowerCase().replace(/[.!?]/g, '').trim();
  if (/^(stop|stop talking|be quiet|silence)$/.test(command)) { stopSpeech(); return toast('Voice stopped.'); }
  if (/^(go |switch to |turn on )?(hologram|hologram mode)$/.test(command)) { setMode('holo'); return toast('Hologram mode on.'); }
  if (/^(normal mode|3d mode|regular view)$/.test(command)) { setMode('3d'); return toast('3D view on.'); }
  if (/^(full screen|fullscreen|go fullscreen)$/.test(command)) return toggleFullscreen();
  if (/^(exit fullscreen|close fullscreen)$/.test(command)) return exitFullscreen();
  if (/^(clear chat|clear conversation)$/.test(command)) return $('clearBtn').click();
  if (/^(mute|mute voice|turn off voice)$/.test(command)) { $('speakReplies').checked = false; stopSpeech(); return toast('Spoken replies muted.'); }
  if (/^(unmute|enable voice|turn on voice)$/.test(command)) { $('speakReplies').checked = true; return toast('Spoken replies enabled.'); }
  sendMessage(text);
}
function speak(text) {
  if (!('speechSynthesis' in window)) return toast('Text-to-speech is not supported.');
  stopSpeech();
  const utterance = new SpeechSynthesisUtterance(text);
  const selected = $('voiceSelect').value;
  if (selected !== '' && voices[Number(selected)]) utterance.voice = voices[Number(selected)];
  utterance.rate = 1.02;
  utterance.pitch = 1.04;
  utterance.onstart = () => {
    speaking = true;
    $('avatarState').textContent = 'Speaking to you';
    setExpression('speaking');
  };
  utterance.onend = utterance.onerror = () => {
    speaking = false;
    $('avatarState').textContent = 'Ready to talk';
    setExpression('neutral');
  };
  speechSynthesis.speak(utterance);
}
function stopSpeech() {
  if ('speechSynthesis' in window) speechSynthesis.cancel();
  speaking = false;
  if (!listening) $('avatarState').textContent = 'Ready to talk';
  if (expression === 'speaking') setExpression('neutral');
}
$('stopVoiceBtn').addEventListener('click', stopSpeech);

// Hologram layout and fullscreen.
$('mode3dBtn').addEventListener('click', () => setMode('3d'));
$('modeHoloBtn').addEventListener('click', () => setMode('holo'));
function setMode(next) {
  mode = next;
  const holo = next === 'holo';
  stage.classList.toggle('hologram', holo);
  $('holoCanvases').classList.toggle('hidden', !holo);
  $('holoHint').classList.toggle('hidden', !holo);
  $('mode3dBtn').classList.toggle('active', !holo);
  $('modeHoloBtn').classList.toggle('active', holo);
  $('avatarState').textContent = holo ? 'Four-sided hologram view' : 'Ready to talk';
  setTimeout(resizeAvatar, 50);
}
$('fullscreenBtn').addEventListener('click', toggleFullscreen);
async function toggleFullscreen() {
  if (stage.classList.contains('fullscreen') || document.fullscreenElement) return exitFullscreen();
  stage.classList.add('fullscreen');
  try { if (stage.requestFullscreen) await stage.requestFullscreen(); } catch {}
  $('fullscreenBtn').textContent = '×';
  setTimeout(resizeAvatar, 100);
}
function exitFullscreen() {
  stage.classList.remove('fullscreen');
  if (document.fullscreenElement && document.exitFullscreen) document.exitFullscreen().catch(() => {});
  $('fullscreenBtn').textContent = '⛶';
  setTimeout(resizeAvatar, 100);
}
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && stage.classList.contains('fullscreen')) exitFullscreen();
});
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    stage.classList.remove('fullscreen');
    $('fullscreenBtn').textContent = '⛶';
    setTimeout(resizeAvatar, 100);
  }
});

// Procedural 3D human avatar with blinking, head motion, expressions and mouth animation.
const mat = (color, roughness = .65, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const skin = mat(0xe4ad91), hair = mat(0x201b2a), jacket = mat(0x182c49, .5, .1);
const eyeWhite = mat(0xf3f5f8, .28), irisMat = new THREE.MeshStandardMaterial({ color: 0x48b8c9, emissive: 0x082b37, roughness: .22 });
const dark = mat(0x1b1721), mouthMat = new THREE.MeshStandardMaterial({ color: 0x54212a, side: THREE.DoubleSide });
function sphere(parent, geo, material, position, scale) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}
function initAvatar() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(31, 1, .1, 50);
  camera.position.set(0, .22, 7.6);
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.25;
  scene.add(new THREE.HemisphereLight(0xb9dcff, 0x111526, 2));
  const key = new THREE.DirectionalLight(0xffdfc7, 3.1); key.position.set(-3, 4, 6); scene.add(key);
  const fill = new THREE.PointLight(0x3cbdff, 3.2, 12); fill.position.set(3, 1, 3); scene.add(fill);
  const rim = new THREE.PointLight(0x7862ff, 4, 10); rim.position.set(-2, 1, -2); scene.add(rim);

  const body = new THREE.Group(); scene.add(body); body.position.y = -1.02;
  torso = sphere(body, new THREE.SphereGeometry(1, 48, 36), jacket, [0, -.65, -.08], [1.25, 1.12, .62]);
  sphere(body, new THREE.SphereGeometry(1, 32, 24), mat(0x1a4d70), [0, -.24, .37], [.74, .54, .15]);
  sphere(body, new THREE.CylinderGeometry(.22, .25, .5, 32), skin, [0, .12, 0], [1, 1, 1]);
  for (const x of [-.93, .93]) sphere(body, new THREE.SphereGeometry(1, 32, 24), jacket, [x, -.3, -.06], [.42, .6, .53]);

  head = new THREE.Group(); scene.add(head); head.position.set(0, .56, .05);
  sphere(head, new THREE.SphereGeometry(1, 64, 48), skin, [0, 0, 0], [.76, 1, .66]);
  sphere(head, new THREE.SphereGeometry(1, 32, 24), skin, [0, -.38, .1], [.58, .45, .55]);
  sphere(head, new THREE.SphereGeometry(1, 48, 32), hair, [0, .64, -.02], [.8, .49, .69]);
  for (const side of [-1, 1]) {
    sphere(head, new THREE.SphereGeometry(1, 24, 18), hair, [side * .68, .27, .08], [.18, .53, .53]);
    sphere(head, new THREE.SphereGeometry(1, 24, 18), skin, [side * .75, -.08, -.01], [.13, .22, .16]);
  }
  for (let i = 0; i < 5; i++) {
    const x = -.48 + i * .24;
    sphere(head, new THREE.SphereGeometry(1, 24, 18), hair, [x, .49 + Math.sin(i * .8) * .08, .52], [.19, .25, .2]);
  }
  eyes = []; brows = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group(); eye.position.set(side * .285, .15, .54); head.add(eye); eyes.push(eye);
    sphere(eye, new THREE.SphereGeometry(1, 32, 24), eyeWhite, [0, 0, 0], [.145, .17, .085]);
    sphere(eye, new THREE.SphereGeometry(1, 28, 20), irisMat, [0, -.005, .073], [.073, .088, .04]);
    sphere(eye, new THREE.SphereGeometry(1, 24, 18), dark, [0, -.005, .106], [.036, .05, .022]);
    const brow = sphere(head, new THREE.SphereGeometry(1, 24, 16), hair, [side * .285, .405, .56], [.2, .052, .075]);
    brows.push(brow);
  }
  sphere(head, new THREE.SphereGeometry(1, 32, 24), skin, [0, -.02, .64], [.105, .17, .12]);
  mouth = sphere(head, new THREE.SphereGeometry(1, 32, 20), mouthMat, [0, -.39, .61], [.17, .025, .05]);
  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, .012, 8, 96), new THREE.MeshBasicMaterial({ color: 0x40bdec, transparent: true, opacity: .36 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, -2.18, 0); scene.add(ring);
  resizeAvatar();
  window.addEventListener('resize', resizeAvatar);
  animate();
}
function resizeAvatar() {
  if (!renderer) return;
  const rect = stage.getBoundingClientRect();
  const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
  renderer.setSize(w, h, false);
  camera.aspect = w / h;
  camera.position.z = w / h < .72 ? 8.3 : w / h > 1.5 ? 7.2 : 7.6;
  camera.updateProjectionMatrix();
  holoCopies.forEach(copy => {
    const r = copy.getBoundingClientRect();
    const dpr = Math.min(devicePixelRatio || 1, 1.5);
    copy.width = Math.max(1, Math.round(r.width * dpr));
    copy.height = Math.max(1, Math.round(r.height * dpr));
  });
}
function setExpression(next) {
  expression = next;
  $('expressionLabel').textContent = ({
    neutral: 'Neutral expression', listening: 'Listening', thinking: 'Thinking',
    speaking: 'Speaking', happy: 'Friendly smile', concerned: 'Concerned'
  })[next] || 'Neutral expression';
  if (!mouth) return;
  const browTilt = next === 'concerned' ? .23 : next === 'surprised' ? -.18 : 0;
  brows.forEach((brow, i) => { brow.rotation.z = i ? browTilt : -browTilt; });
  const shapes = { happy: [.2, .055], concerned: [.14, .018], speaking: [.17, .08], listening: [.145, .018], thinking: [.12, .018] };
  const shape = shapes[next] || [.16, .025];
  mouth.scale.set(shape[0], shape[1], .05);
}
function animate() {
  requestAnimationFrame(animate);
  if (!renderer) return;
  const t = clock.getElapsedTime();
  head.position.y = .56 + Math.sin(t * 1.45) * .025;
  head.rotation.y = Math.sin(t * .52) * .045;
  head.rotation.z = Math.sin(t * .8) * .012;
  torso.scale.y = 1.12 + Math.sin(t * 1.45) * .009;
  const blink = (t % 4.7 > 4.55 && t % 4.7 < 4.68) ? .12 : 1;
  eyes.forEach(eye => { eye.scale.y = blink; });
  if (expression === 'speaking') mouth.scale.y = .025 + Math.abs(Math.sin(t * 12)) * .105;
  else if (expression === 'happy') mouth.scale.y = .045 + Math.sin(t * 2) * .008;
  renderer.render(scene, camera);
  if (mode === 'holo' && !$('holoCanvases').classList.contains('hidden')) {
    holoCopies.forEach(copy => {
      const ctx = copy.getContext('2d');
      if (ctx && copy.width && copy.height) {
        ctx.clearRect(0, 0, copy.width, copy.height);
        ctx.drawImage(canvas, 0, 0, copy.width, copy.height);
      }
    });
  }
}
boot();
