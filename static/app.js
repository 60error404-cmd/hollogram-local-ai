let THREE = null;

const $ = id => document.getElementById(id);
const appShell = $('appShell');
const stage = $('avatarStage');
const canvas = $('avatarCanvas');
const messagesEl = $('chatMessages');
const input = $('messageInput');
const modelSelect = $('modelSelect');
const SYSTEM_PROMPT = 'You are Holo, a helpful conversational AI assistant. Answer the actual intent of the latest user message directly. Do not repeat, quote, narrate, or paraphrase the user message unless explicitly asked. Do not begin with a greeting unless the user is greeting you. Avoid filler. Give a useful, natural answer and ask one focused question only when essential information is missing. Never claim to have heard or seen something unless it was provided.';
const clientId = getClientId();

let conversation = [{ role: 'system', content: SYSTEM_PROMPT }];
let busy = false;
let remoteBusy = false;
let mode = '3d';
let expression = 'neutral';
let activeChatAbortController = null;
let queuedMessages = [];
let voices = [];
let defaultSpeechVoice = null;
let speechRequestId = 0;
let speaking = false;
let renderer = null;
let scene = null;
let camera = null;
let head = null;
let torso = null;
let mouth = null;
let mouthPulse = 0;
let lastHologramSpeech = "Hello! I'm Holo. How can I help you?";
let eyes = [];
let core = null;
let coreLight = null;
let avatarReady = false;
let avatarUsingFallback = false;
let preferredModelFromSession = null;
let clock = null;

function getClientId() {
  return (window.crypto && crypto.randomUUID && crypto.randomUUID()) ||
    ('holo-' + Math.random().toString(36).slice(2));
}

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let data = {};
  try { data = await response.json(); } catch {}
  if (!response.ok) throw new Error(data.detail || 'Request failed (' + response.status + ').');
  return data;
}

function toast(message) {
  const el = $('toast');
  if (!el) return;
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3600);
}

function setVoiceStatus(message, state = '') {
  const element = $('voiceStatus');
  if (!element) return;
  element.textContent = message;
  element.classList.remove('speaking', 'error', 'ready');
  if (state) element.classList.add(state);
}

function setHologramSpeech(text) {
  const clean = String(text || '').trim();
  if (clean) lastHologramSpeech = clean.slice(0, 1200);
  const bubble = $('holoSpeechText');
  if (bubble) bubble.textContent = lastHologramSpeech;
}

function addMessage(role, text, options = {}) {
  const row = document.createElement('div');
  row.className = 'message-row ' + role + (options.remote ? ' remote' : '');
  if (role === 'assistant') {
    const badge = document.createElement('div');
    badge.className = 'mini-avatar';
    badge.textContent = 'H';
    row.append(badge);
  }
  const content = document.createElement('div');
  content.className = 'message-content';
  const meta = document.createElement('div');
  meta.className = 'message-meta';
  meta.textContent = role === 'user' ? (options.remote ? 'YOU · VOICE CONSOLE' : 'YOU') : 'HOLO';
  const p = document.createElement('p');
  p.textContent = text;
  content.append(meta, p);
  row.append(content);
  messagesEl.append(row);
  messagesEl.scrollTop = messagesEl.scrollHeight;
  return p;
}

function renderMessages() {
  messagesEl.innerHTML = '';
  const entries = conversation.filter(message => message.role !== 'system');
  if (!entries.length) {
    const welcome = document.createElement('div');
    welcome.className = 'welcome-card';
    welcome.innerHTML = '<span class="welcome-avatar">H</span><div><span class="message-meta">HOLO <i>READY</i></span><p>Fresh session. What would you like to explore?</p></div>';
    messagesEl.append(welcome);
    return;
  }
  entries.forEach(message => addMessage(message.role, message.content));
}

function messagesForRequest() {
  const system = conversation.find(message => message.role === 'system') || { role: 'system', content: SYSTEM_PROMPT };
  return [system, ...conversation.filter(message => message.role !== 'system').slice(-39)];
}

async function loadConversation() {
  try {
    const data = await api('/api/conversation');
    preferredModelFromSession = data.model || null;
    if (Array.isArray(data.messages) && data.messages.length) {
      const system = data.messages.find(message => message.role === 'system') || { role: 'system', content: SYSTEM_PROMPT };
      conversation = [system, ...data.messages.filter(message => message.role !== 'system')].slice(-40);
      renderMessages();
    }
  } catch (error) {
    toast('Could not restore the shared conversation: ' + error.message);
  }
}

function connectEvents() {
  const stream = new EventSource('/api/events?clientId=' + encodeURIComponent(clientId));
  stream.onmessage = event => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (data.type === 'remote-user') {
      remoteBusy = true;
      setHologramSpeech('Listening to your message…');
      updateStopButtons();
      conversation.push({ role: 'user', content: data.content });
      conversation = trimClientConversation(conversation);
      addMessage('user', data.content, { remote: true });
    } else if (data.type === 'remote-assistant') {
      remoteBusy = false;
      updateStopButtons();
      const lastUser = [...conversation].reverse().find(message => message.role === 'user');
      const answer = normalizeAssistantReply(data.content, lastUser && lastUser.content);
      setHologramSpeech(answer);
      conversation.push({ role: 'assistant', content: answer });
      conversation = trimClientConversation(conversation);
      addMessage('assistant', answer, { remote: true });
      if (data.model) $('activeModel').textContent = data.model;
      setExpression('happy');
      if ($('speakReplies').checked) speak(answer);
      else setTimeout(() => setExpression('neutral'), 1000);
      processQueuedMessages();
    } else if (data.type === 'remote-error') {
      remoteBusy = false;
      updateStopButtons();
      addMessage('assistant', 'I could not complete the request: ' + data.message, { remote: true });
      toast(data.message);
      setExpression('concerned');
      processQueuedMessages();
    } else if (data.type === 'remote-stopped') {
      remoteBusy = false;
      updateStopButtons();
      toast('The answer was stopped from the voice console.');
      setExpression('neutral');
      processQueuedMessages();
    } else if (data.type === 'model-sync') {
      if (data.model && [...modelSelect.options].some(option => option.value === data.model)) modelSelect.value = data.model;
      $('activeModel').textContent = data.model || '';
    } else if (data.type === 'conversation-sync') {
      if (Array.isArray(data.messages)) {
        const system = data.messages.find(message => message.role === 'system') || { role: 'system', content: SYSTEM_PROMPT };
        conversation = [system, ...data.messages.filter(message => message.role !== 'system')].slice(-40);
        renderMessages();
      }
    }
  };
  stream.onerror = () => {
    $('connectionLabel').textContent = 'RECONNECTING SESSION';
  };
}

function processQueuedMessages() {
  if (!busy && !remoteBusy && queuedMessages.length) sendMessage(queuedMessages.shift());
}

function trimClientConversation(messages) {
  const system = messages.find(message => message.role === 'system') || { role: 'system', content: SYSTEM_PROMPT };
  return [system, ...messages.filter(message => message.role !== 'system').slice(-39)];
}

async function streamChat(messages, onToken, signal) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({
      messages,
      model: modelSelect.value || undefined,
      temperature: 0.35,
      clientId
    }),
    signal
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
    const dataLines = block.split(/\r?\n/)
      .filter(line => line.startsWith('data:'))
      .map(line => line.slice(5).trim());
    if (!dataLines.length) return;
    const event = JSON.parse(dataLines.join('\n'));
    if (event.type === 'token') {
      result.reply += event.content || '';
      onToken(event.content || '');
    } else if (event.type === 'done') {
      result.model = event.model || result.model;
      result.modelSource = event.modelSource || result.modelSource;
      result.done = true;
    } else if (event.type === 'error') {
      throw new Error(event.message || 'Ollama returned an error.');
    } else if (event.type === 'stopped') {
      const error = new Error('Answer stopped.');
      error.name = 'AbortError';
      throw error;
    }
  }

  while (true) {
    const chunk = await reader.read();
    if (chunk.done) break;
    buffer += decoder.decode(chunk.value, { stream: true });
    let separator;
    while ((separator = buffer.indexOf('\n\n')) !== -1) {
      const eventBlock = buffer.slice(0, separator).replace(/\r$/, '');
      buffer = buffer.slice(separator + 2);
      if (eventBlock.trim() && !eventBlock.trim().startsWith(':')) processEvent(eventBlock);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim() && !buffer.trim().startsWith(':')) processEvent(buffer);
  if (!result.done) throw new Error('The connection closed before Ollama finished replying.');
  return result;
}

function isDirectGreeting(text) {
  return /^(?:hi|hello|hey|howdy|good morning|good afternoon|good evening)[.!?\s]*$/i.test(String(text || '').trim());
}
function normalizeAssistantReply(reply, userMessage) {
  const userText = String(userMessage || '').trim();
  let answer = String(reply || '').trim().replace(/^\s*(?:assistant|holo)\s*:\s*/i, '');
  if (!isDirectGreeting(userText)) {
    answer = answer.replace(/^(?:hello|hi|hey|greetings|howdy)(?:\s+there)?[\s,!.:-]*/i, '').trim();
  }
  answer = answer.replace(/^(?:you said|you wrote|your message was)\s*[:,]?\s*/i, '').trim();
  const comparable = value => String(value || '').toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ').trim();
  const userNormalized = comparable(userText);
  const answerNormalized = comparable(answer);
  const userWords = userNormalized ? userNormalized.split(' ') : [];
  const answerWords = answerNormalized ? answerNormalized.split(' ') : [];
  if (!isDirectGreeting(userText) && userNormalized &&
      (answerNormalized === userNormalized || answerNormalized.startsWith(userNormalized))) {
    return 'I understood. What would you like me to help you with?';
  }
  if (!isDirectGreeting(userText) && userWords.length >= 6 && answerWords.length >= 6) {
    const overlap = userWords.filter(word => answerWords.includes(word)).length / userWords.length;
    const lengthRatio = answerWords.length / userWords.length;
    if (overlap >= 0.94 && lengthRatio >= 0.85 && lengthRatio <= 1.3) {
      return 'I understood. What would you like me to help you with?';
    }
  }
  return answer || (isDirectGreeting(userText) ? 'Hi! What can I help you with?' : 'What would you like me to help you with?');
}

async function sendMessage(text) {
  const clean = String(text || '').trim();
  if (!clean) return;
  if (busy || remoteBusy) {
    queuedMessages.push(clean);
    input.value = '';
    resizeInput();
    toast('Message added to the queue.');
    return;
  }
  conversation.push({ role: 'user', content: clean });
  conversation = trimClientConversation(conversation);
  setHologramSpeech('Thinking about your message…');
  addMessage('user', clean);
  input.value = '';
  resizeInput();

  busy = true;
  const controller = new AbortController();
  activeChatAbortController = controller;
  updateStopButtons();
  $('sendBtn').disabled = true;
  $('thinkingBar').classList.remove('hidden');
  setExpression('thinking');
  const replyElement = addMessage('assistant', '');
  let streamedText = '';

  try {
    const result = await streamChat(messagesForRequest(), token => {
      streamedText += token;
      replyElement.textContent = streamedText;
      setHologramSpeech(streamedText);
      messagesEl.scrollTop = messagesEl.scrollHeight;
    }, controller.signal);
    const finalReply = normalizeAssistantReply(result.reply, clean);
    replyElement.textContent = finalReply;
    setHologramSpeech(finalReply);
    conversation.push({ role: 'assistant', content: finalReply });
    conversation = trimClientConversation(conversation);
    if (result.model) $('activeModel').textContent = result.model;
    setExpression('happy');
    if ($('speakReplies').checked) speak(finalReply);
    else setTimeout(() => setExpression('neutral'), 1000);
  } catch (error) {
    if (error && error.name === 'AbortError') {
      replyElement.closest('.message-row')?.remove();
      toast('Answer stopped.');
      setExpression('neutral');
    } else {
      replyElement.textContent = 'I could not complete the Ollama request: ' + error.message;
      toast(error.message);
      setExpression('concerned');
    }
  } finally {
    busy = false;
    if (activeChatAbortController === controller) activeChatAbortController = null;
    $('sendBtn').disabled = false;
    $('thinkingBar').classList.add('hidden');
    updateStopButtons();
    processQueuedMessages();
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
  input.style.height = Math.min(input.scrollHeight, 120) + 'px';
}

$('clearBtn').addEventListener('click', async () => {
  queuedMessages = [];
  stopAnswer();
  conversation = [{ role: 'system', content: SYSTEM_PROMPT }];
  renderMessages();
  try {
    await api('/api/conversation', {
      method: 'POST',
      body: JSON.stringify({ messages: conversation, clientId })
    });
  } catch (error) {
    toast('Could not clear the shared session: ' + error.message);
  }
});

function prepareSpeechText(value) {
  return String(value || '')
    .replace(/\x60{3}[\s\S]*?\x60{3}/g, ' ')
    .replace(/!\[[^\]]*\]\([^)]+\)/g, ' ')
    .replace(/\[([^\]]+)\]\(https?:\/\/[^)]+\)/g, '$1')
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[#*0-9]\uFE0F?\u20E3/gu, ' ')
    .replace(/[\p{Extended_Pictographic}\p{Emoji_Modifier}\p{Regional_Indicator}\uFE0F\u200D\u{E0020}-\u{E007F}]/gu, ' ')
    .replace(/[*_~#>|]/g, ' ')
    .replace(/^\s*[-+]\s+/gm, ' ')
    .replace(/[ \t]+/g, ' ')
    .replace(/\s*\n+\s*/g, '. ')
    .replace(/\s+([,.;:!?])/g, '$1')
    .replace(/([.!?])\1+/g, '$1')
    .trim();
}

function chooseDefaultVoice() {
  if (!voices.length) return null;
  const language = (navigator.language || 'en-US').toLowerCase();
  const languagePrefix = language.split('-')[0];
  const sameLanguage = voices.filter(voice => (voice.lang || '').toLowerCase().startsWith(languagePrefix));
  const englishVoices = voices.filter(voice => (voice.lang || '').toLowerCase().startsWith('en'));
  const pool = sameLanguage.length ? sameLanguage : (englishVoices.length ? englishVoices : voices);
  const masculineName = /\b(male|man|masculine|david|daniel|fred|guy|mark|james|thomas|oliver|aaron|ryan|arthur|george|matthew|andrew|christopher|liam|rishi|alex)\b/i;
  const feminineName = /\b(female|woman|feminine|zira|aria|jenny|samantha|victoria|susan|hazel|sonia|ava|eva|emma|libby|michelle|joanna|kendra|tessa)\b/i;
  const masculine = pool.filter(voice => masculineName.test(voice.name || ''));
  const candidates = masculine.length ? masculine : pool.filter(voice => !feminineName.test(voice.name || ''));
  const choices = candidates.length ? candidates : pool;
  return choices.slice().sort((a, b) => {
    const score = voice => {
      const voiceLanguage = (voice.lang || '').toLowerCase();
      return (voiceLanguage === language ? 30 : 0) +
        (voice.default ? 4 : 0) +
        (voice.localService ? 2 : 0);
    };
    return score(b) - score(a);
  })[0] || null;
}
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices();
  defaultSpeechVoice = chooseDefaultVoice();
  const select = $('voiceSelect');
  if (!select) return;
  const previous = select.value;
  select.innerHTML = '';
  select.add(new Option(defaultSpeechVoice ? 'Auto · ' + defaultSpeechVoice.name : 'Auto voice', 'auto'));
  voices.forEach((voice, index) => select.add(new Option(voice.name + ' · ' + voice.lang, String(index))));
  select.value = previous && previous !== 'auto' && voices[Number(previous)] ? previous : 'auto';
}

function speak(text) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    setVoiceStatus('TTS NOT SUPPORTED', 'error');
    toast('This browser does not provide speech synthesis. Try current Chrome or Edge.');
    return false;
  }

  const clean = prepareSpeechText(text);
  if (!clean) {
    setVoiceStatus('NO SPEAKABLE TEXT', 'error');
    return false;
  }

  try {
    const availableVoices = speechSynthesis.getVoices();
    if (availableVoices && availableVoices.length) {
      voices = availableVoices;
      defaultSpeechVoice = chooseDefaultVoice();
      loadVoices();
    }
  } catch (error) {
    console.warn('Could not refresh speech voices:', error);
  }

  stopSpeech();
  const job = speechRequestId;
  const selected = $('voiceSelect') ? $('voiceSelect').value : 'auto';
  const selectedVoice = selected !== 'auto' ? voices[Number(selected)] : null;
  const voice = selectedVoice || defaultSpeechVoice || voices.find(item => item.default) || voices[0] || null;
  const utterance = new SpeechSynthesisUtterance(clean);
  utterance.lang = (voice && voice.lang) || navigator.language || 'en-US';
  if (voice) utterance.voice = voice;
  utterance.rate = 0.96;
  utterance.pitch = 0.78;
  utterance.volume = 1;

  let started = false;
  let startWatchdog = null;
  utterance.onstart = () => {
    if (job !== speechRequestId) return;
    started = true;
    if (startWatchdog) clearTimeout(startWatchdog);
    speaking = true;
    setVoiceStatus('SPEAKING', 'speaking');
    $('avatarState').textContent = avatarUsingFallback ? '2D AVATAR SPEAKING' : 'SPEAKING';
    setExpression('speaking');
    updateStopButtons();
  };
  utterance.onboundary = event => {
    if (job !== speechRequestId) return;
    if (event.name === 'word' || event.charLength > 0) {
      mouthPulse = Math.min(0.75, mouthPulse + 0.42);
    }
  };
  utterance.onend = () => {
    if (job !== speechRequestId) return;
    if (startWatchdog) clearTimeout(startWatchdog);
    speaking = false;
    mouthPulse = 0;
    setVoiceStatus('VOICE READY', 'ready');
    $('avatarState').textContent = avatarUsingFallback ? '2D AVATAR READY' : 'READY';
    setExpression('neutral');
    updateStopButtons();
  };
  utterance.onerror = event => {
    if (job !== speechRequestId) return;
    if (startWatchdog) clearTimeout(startWatchdog);
    speaking = false;
    mouthPulse = 0;
    setVoiceStatus('VOICE ERROR', 'error');
    setExpression('neutral');
    updateStopButtons();
    const reason = event.error || 'unknown speech error';
    console.error('Holo speech synthesis error:', reason);
    toast('Voice output failed: ' + reason + '. Check system sound output and installed browser voices.');
  };

  setVoiceStatus('STARTING VOICE…');
  try {
    // Do not defer this call: TEST VOICE must retain the user click activation.
    speechSynthesis.cancel();
    speechSynthesis.resume();
    speechSynthesis.speak(utterance);
    startWatchdog = setTimeout(() => {
      if (job !== speechRequestId || started || speaking) return;
      const state = {
        voices: speechSynthesis.getVoices().length,
        speaking: speechSynthesis.speaking,
        pending: speechSynthesis.pending,
        paused: speechSynthesis.paused
      };
      if (!state.speaking && !state.pending) {
        setVoiceStatus(state.voices ? 'VOICE DID NOT START' : 'NO SYSTEM VOICES', 'error');
        toast(state.voices
          ? 'The browser did not start speech. Check the selected output device and volume.'
          : 'No speech voices are installed or available to this browser. Install a system voice or try another browser.');
        console.warn('Holo speech did not start:', state);
      }
    }, 3000);
    return true;
  } catch (error) {
    setVoiceStatus('VOICE ERROR', 'error');
    toast('Could not start spoken output: ' + error.message);
    return false;
  }
}
function stopSpeech() {
  speechRequestId += 1;
  if ('speechSynthesis' in window) {
    try {
      speechSynthesis.cancel();
      speechSynthesis.resume();
    } catch {}
  }
  speaking = false;
  mouthPulse = 0;
  setVoiceStatus('VOICE READY', 'ready');
  updateStopButtons();
}
async function stopAnswer() {
  const wasActive = Boolean(activeChatAbortController || speaking);
  if (activeChatAbortController) activeChatAbortController.abort();
  stopSpeech();
  try {
    const result = await api('/api/stop', {
      method: 'POST',
      body: JSON.stringify({ clientId })
    });
    if (result.stopped && remoteBusy) remoteBusy = false;
  } catch {}
  updateStopButtons();
  processQueuedMessages();
  if (wasActive) toast('Stopping the current answer…');
  setExpression('neutral');
}
$('chatStopBtn').addEventListener('click', stopAnswer);
const stopVoiceButton = $('stopVoiceBtn');
if (stopVoiceButton) stopVoiceButton.addEventListener('click', stopAnswer);
$('testVoiceBtn').addEventListener('click', () => {
  const started = speak('Voice test. Holo is ready. Can you hear this message?');
  if (started) setVoiceStatus('VOICE TEST QUEUED');
});
function updateStopButtons() {
  const enabled = busy || remoteBusy || speaking;
  if ($('chatStopBtn')) $('chatStopBtn').disabled = !enabled;
  if ($('stopVoiceBtn')) $('stopVoiceBtn').disabled = !enabled;
}

$('mode3dBtn').addEventListener('click', () => setMode('3d'));
$('modeHoloBtn').addEventListener('click', () => setMode('holo'));
function setMode(next) {
  mode = next;
  const hologram = next === 'holo';
  stage.classList.toggle('hologram', hologram);
  $('mode3dBtn').classList.toggle('active', !hologram);
  $('modeHoloBtn').classList.toggle('active', hologram);
  $('avatarState').textContent = speaking ? 'SPEAKING' : (hologram ? 'HOLOGRAM PROJECTION' : 'READY');
  if (hologram) setHologramSpeech(lastHologramSpeech);
  setTimeout(resizeAvatar, 50);
}
$('fullscreenBtn').addEventListener('click', toggleFullscreen);
async function toggleFullscreen() {
  if (stage.classList.contains('fullscreen') || document.fullscreenElement) {
    stage.classList.remove('fullscreen');
    if (document.fullscreenElement && document.exitFullscreen) {
      try { await document.exitFullscreen(); } catch {}
    }
    $('fullscreenBtn').textContent = '⛶';
  } else {
    stage.classList.add('fullscreen');
    try { if (stage.requestFullscreen) await stage.requestFullscreen(); } catch {}
    $('fullscreenBtn').textContent = '×';
  }
  setTimeout(resizeAvatar, 100);
}
document.addEventListener('fullscreenchange', () => {
  if (!document.fullscreenElement) {
    stage.classList.remove('fullscreen');
    $('fullscreenBtn').textContent = '⛶';
    setTimeout(resizeAvatar, 100);
  }
});
document.addEventListener('keydown', event => {
  if (event.key === 'Escape' && stage.classList.contains('fullscreen')) {
    stage.classList.remove('fullscreen');
    $('fullscreenBtn').textContent = '⛶';
    setTimeout(resizeAvatar, 100);
  }
});

// A violet wireframe human bust, built locally with Three.js instead of an image asset.
function addTube(parent, points, radius, material) {
  const curve = new THREE.CatmullRomCurve3(points.map(point => new THREE.Vector3(...point)));
  const mesh = new THREE.Mesh(new THREE.TubeGeometry(curve, 36, radius, 6, false), material);
  parent.add(mesh);
  return mesh;
}
function addEllipse(parent, cx, cy, cz, rx, ry, material) {
  const points = [];
  for (let i = 0; i <= 48; i++) {
    const angle = Math.PI * 2 * i / 48;
    points.push([cx + Math.cos(angle) * rx, cy + Math.sin(angle) * ry, cz]);
  }
  return addTube(parent, points, 0.009, material);
}
function addWireShape(parent, geometry, position, scale, material) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}

async function initAvatar() {
  try {
    // Load Three.js inside the avatar initializer. If the module or WebGL
    // fails, the chat and voice UI still start and the SVG avatar is shown.
    THREE = await import('/vendor/three.module.js');
    clock = new THREE.Clock();
    scene = new THREE.Scene();
    camera = new THREE.PerspectiveCamera(31, 1, 0.1, 60);
    camera.position.set(0, -0.12, 8.4);
    renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance'
    });
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 1.7));
    renderer.outputColorSpace = THREE.SRGBColorSpace;
    renderer.toneMapping = THREE.ACESFilmicToneMapping;
    renderer.toneMappingExposure = 1.45;

    scene.add(new THREE.HemisphereLight(0xdcc5ff, 0x06020d, 1.8));
    const keyLight = new THREE.PointLight(0xb45cff, 5.5, 14);
    keyLight.position.set(-2.6, 2.4, 4);
    scene.add(keyLight);
    const rimLight = new THREE.PointLight(0x586bff, 3.2, 12);
    rimLight.position.set(3, 0.5, -2);
    scene.add(rimLight);

    const wire = new THREE.MeshBasicMaterial({
      color: 0xb45cff,
      wireframe: true,
      transparent: true,
      opacity: 0.72
    });
    const wireBright = new THREE.MeshBasicMaterial({
      color: 0xe1a7ff,
      wireframe: true,
      transparent: true,
      opacity: 0.38
    });
    const glow = new THREE.MeshBasicMaterial({ color: 0xe7b8ff });
    const darkFace = new THREE.MeshBasicMaterial({
      color: 0x210b37,
      transparent: true,
      opacity: 0.12
    });

    torso = new THREE.Group();
    scene.add(torso);
    addWireShape(torso, new THREE.SphereGeometry(1, 44, 30), [0, -1.28, -0.12], [1.07, 1.0, 0.48], wire);
    addWireShape(torso, new THREE.SphereGeometry(1, 44, 28), [0, -0.86, 0.03], [1.48, 0.62, 0.48], wire);
    addWireShape(torso, new THREE.CylinderGeometry(0.22, 0.31, 0.48, 24, 10, true), [0, -0.61, 0.08], [1, 1, 1], wireBright);
    addTube(torso, [[-0.72,-0.82,0.42],[-0.4,-0.63,0.48],[0,-0.58,0.5],[0.4,-0.63,0.48],[0.72,-0.82,0.42]], 0.012, glow);

    head = new THREE.Group();
    head.position.set(0, 0.48, 0.06);
    scene.add(head);
    addWireShape(head, new THREE.SphereGeometry(0.7, 48, 36), [0, 0, 0], [0.84, 1.16, 0.72], wire);
    addWireShape(head, new THREE.SphereGeometry(0.68, 42, 30), [0, -0.05, 0.025], [0.82, 1.12, 0.705], darkFace);

    for (const side of [-1, 1]) {
      addTube(head, [[side*0.48,0.04,0.46],[side*0.62,-0.1,0.28],[side*0.58,-0.42,0.28],[side*0.38,-0.72,0.34]], 0.008, wireBright);
      addEllipse(head, side * 0.69, -0.03, 0.02, 0.075, 0.17, wireBright);
      addEllipse(head, side * 0.245, 0.13, 0.57, 0.16, 0.065, glow);
      addEllipse(head, side * 0.245, 0.13, 0.575, 0.08, 0.026, wireBright);
      addTube(head, [[side*0.1,0.265,0.57],[side*0.19,0.31,0.58],[side*0.29,0.32,0.56],[side*0.39,0.27,0.52]], 0.012, wireBright);
      const eye = new THREE.Mesh(new THREE.SphereGeometry(0.035, 16, 12), glow);
      eye.position.set(side * 0.245, 0.13, 0.59);
      head.add(eye);
      eyes.push(eye);
    }
    addTube(head, [[0,0.06,0.59],[0,-0.12,0.62],[0.04,-0.28,0.58],[0,-0.34,0.58]], 0.012, wireBright);
    addTube(head, [[-0.12,-0.35,0.56],[0,-0.39,0.61],[0.12,-0.35,0.56]], 0.009, glow);

    mouth = new THREE.Group();
    mouth.position.set(0, -0.48, 0.59);
    head.add(mouth);
    const mouthCavity = new THREE.Mesh(
      new THREE.CircleGeometry(0.135, 32),
      new THREE.MeshBasicMaterial({ color: 0x10051b, side: THREE.DoubleSide })
    );
    mouthCavity.scale.y = 0.28;
    mouth.add(mouthCavity);
    addEllipse(mouth, 0, 0, 0.018, 0.17, 0.048, glow);
    addTube(mouth, [[-0.145,-0.006,0.02],[-0.08,-0.035,0.025],[0,-0.04,0.03],[0.08,-0.035,0.025],[0.145,-0.006,0.02]], 0.007, wireBright);

    const halo = new THREE.Mesh(
      new THREE.TorusGeometry(1.16, 0.008, 8, 120),
      new THREE.MeshBasicMaterial({ color: 0x9a42f5, transparent: true, opacity: 0.32 })
    );
    halo.position.set(0, -1.86, -0.1);
    halo.rotation.x = Math.PI / 2.1;
    scene.add(halo);

    const particlePositions = [];
    for (let i = 0; i < 150; i++) {
      particlePositions.push(
        (Math.random() - 0.5) * 4.4,
        (Math.random() - 0.5) * 4.5,
        (Math.random() - 0.5) * 1.4 - 0.65
      );
    }
    const particleGeometry = new THREE.BufferGeometry();
    particleGeometry.setAttribute('position', new THREE.Float32BufferAttribute(particlePositions, 3));
    scene.add(new THREE.Points(particleGeometry, new THREE.PointsMaterial({
      color: 0xc27bff,
      size: 0.018,
      transparent: true,
      opacity: 0.7
    })));

    core = halo;
    coreLight = keyLight;
    avatarReady = true;
    resizeAvatar();
    window.addEventListener('resize', resizeAvatar);
    window.addEventListener('orientationchange', () => setTimeout(resizeAvatar, 120));
    if (window.ResizeObserver) {
      const observer = new ResizeObserver(() => requestAnimationFrame(resizeAvatar));
      observer.observe(stage);
    }
    animate();
  } catch (error) {
    avatarReady = false;
    avatarUsingFallback = true;
    console.error('Holo 3D avatar could not initialize; using the built-in 2D fallback:', error);
    if (renderer) {
      try { renderer.dispose(); } catch {}
      renderer = null;
    }
    if (canvas) canvas.style.display = 'none';
    const fallback = $('avatarFallback');
    if (fallback) fallback.classList.add('visible');
    $('avatarState').textContent = '2D AVATAR READY';
    toast('3D graphics are unavailable. Holo switched to its built-in wireframe avatar.');
  }
}

function getAvatarCameraDistance(aspect, fovDegrees = 31) {
  const safeAspect = Math.max(0.05, Number(aspect) || 1);
  const tangent = Math.tan((fovDegrees * Math.PI / 180) / 2);
  return Math.max(7.4, 2.08 / tangent, 1.78 / (safeAspect * tangent));
}
function resizeAvatar() {
  if (!renderer || !camera) return;
  const rect = stage.getBoundingClientRect();
  const width = Math.max(1, rect.width);
  const height = Math.max(1, rect.height);
  renderer.setSize(width, height, false);
  camera.aspect = width / height;
  const targetY = -0.18;
  camera.position.set(0, targetY, getAvatarCameraDistance(width / height, camera.fov));
  camera.lookAt(0, targetY, 0);
  camera.updateProjectionMatrix();
}
function setExpression(next) {
  expression = next;
  const labels = {
    neutral: 'NEUTRAL',
    thinking: 'THINKING',
    speaking: 'SPEAKING',
    happy: 'FRIENDLY',
    concerned: 'ATTENTIVE'
  };
  $('expressionLabel').textContent = labels[next] || 'NEUTRAL';
  stage.classList.toggle('avatar-speaking', next === 'speaking');
}
function animate() {
  requestAnimationFrame(animate);
  if (!renderer || !scene || !camera) return;
  const time = clock.getElapsedTime();
  if (head) {
    head.position.y = 0.48 + Math.sin(time * 1.15) * 0.025;
    head.rotation.y = Math.sin(time * 0.35) * 0.035;
    head.rotation.z = Math.sin(time * 0.7) * 0.008;
  }
  if (torso) torso.scale.y = 1 + Math.sin(time * 1.15) * 0.008;
  if (core) core.rotation.z = time * 0.08;
  if (coreLight) coreLight.intensity = 4.6 + Math.sin(time * 1.8) * 0.8;
  const pulse = 0.75 + (Math.sin(time * 3) + 1) * 0.12;
  eyes.forEach(eye => eye.scale.setScalar(pulse));
  if (mouth) {
    // Word-boundary events add emphasis; the continuous movement keeps lips
    // animated on voices/browsers which do not emit boundary events.
    const rhythmicOpen = Math.abs(Math.sin(time * 10.5)) * 0.62;
    const openAmount = speaking ? 0.34 + rhythmicOpen + mouthPulse : (expression === 'happy' ? 0.38 : 0.22);
    mouth.scale.y += (openAmount - mouth.scale.y) * 0.34;
    mouthPulse *= 0.84;
  }
  renderer.render(scene, camera);
}

modelSelect.addEventListener('change', async () => {
  if (!modelSelect.value) return;
  $('activeModel').textContent = modelSelect.value;
  try {
    await api('/api/model', {
      method: 'POST',
      body: JSON.stringify({ model: modelSelect.value, clientId })
    });
  } catch (error) {
    toast('Could not save model selection: ' + error.message);
  }
});

async function boot() {
  appShell.classList.remove('hidden');
  await initAvatar();
  setHologramSpeech(lastHologramSpeech);
  if ('speechSynthesis' in window) {
    loadVoices();
    if (typeof speechSynthesis.addEventListener === 'function') speechSynthesis.addEventListener('voiceschanged', loadVoices);
    else speechSynthesis.onvoiceschanged = loadVoices;
  }
  connectEvents();
  await loadConversation();
  try {
    const data = await api('/api/models');
    modelSelect.innerHTML = '';
    if (Array.isArray(data.models) && data.models.length) {
      data.models.forEach(name => modelSelect.add(new Option(name, name)));
      modelSelect.value = data.models.includes(preferredModelFromSession) ? preferredModelFromSession : (data.models.includes(data.model) ? data.model : data.models[0]);
      $('activeModel').textContent = modelSelect.value;
      $('connectionLabel').textContent = 'OLLAMA CONNECTED';
      if (data.configurationWarning) toast(data.configurationWarning);
    } else {
      modelSelect.add(new Option('No models installed', ''));
      $('activeModel').textContent = 'NO MODEL FOUND';
      $('connectionLabel').textContent = 'NO MODELS INSTALLED';
    }
  } catch (error) {
    modelSelect.innerHTML = '<option value="">Ollama unavailable</option>';
    $('activeModel').textContent = 'OLLAMA OFFLINE';
    $('connectionLabel').textContent = 'OLLAMA OFFLINE';
    toast(error.message);
  }
  $('avatarState').textContent = avatarUsingFallback ? '2D AVATAR READY' : (avatarReady ? 'READY' : 'AVATAR UNAVAILABLE');
  updateStopButtons();
}
boot().catch(error => {
  console.error('Holo application startup failed:', error);
  toast('Holo startup error: ' + (error.message || String(error)));
  $('connectionLabel').textContent = 'STARTUP ERROR';
});
