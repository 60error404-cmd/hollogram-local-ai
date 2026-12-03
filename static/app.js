async function boot() {
  appShell.classList.remove('hidden');

  // Start the microphone and avatar independently of Ollama. A slow or offline
  // model server must not prevent the browser's voice interface from starting.
  initSpeech();
  if (!renderer) initAvatar();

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
}

import * as THREE from '/vendor/three.module.js';

const $ = id => document.getElementById(id);
const stage = $('avatarStage');
const canvas = $('avatarCanvas');
const holoCopies = [...document.querySelectorAll('.holo-copy')];
const appShell = $('appShell');
const activeModel = $('activeModel');
const messagesEl = $('chatMessages');
const input = $('messageInput');

let conversation = [{ role: 'system', content: 'You are Holo, a helpful conversational AI assistant. Answer the actual intent of the latest user message directly. Do not repeat, quote, narrate, or paraphrase the user message unless they explicitly ask you to. Do not begin with Hello, Hi, Hey, greetings, or a self-introduction unless the user is explicitly greeting you. Avoid generic openers and filler. Give a useful answer in a natural tone; ask one focused question only when essential information is missing. Never claim to have heard or seen something unless it was actually provided.' }];
let busy = false;
let listening = false;
let recognitionStarting = false;
let speaking = false;
let mode = '3d';
let expression = 'neutral';
let recognition = null;
let voices = [];
let speechRequestId = 0;
let activeChatAbortController = null;
let liveTranscriptText = '';
let liveTranscriptRow = null;
let liveTranscriptParagraph = null;
let liveTranscriptMeta = null;
let renderer, scene, camera, head, torso, mouth, coreGlow, coreLight, defaultSpeechVoice = null;
let eyes = [], brows = [];
const clock = new THREE.Clock();

async function api(path, options = {}) {
  const response = await fetch(path, {
    ...options,
    headers: { 'Content-Type': 'application/json', ...(options.headers || {}) }
  });
  let data = {};
  try { data = await response.json(); } catch {}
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

async function streamChat(messages, onToken, signal) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, temperature: 0.35 }),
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

  const comparable = value => String(value || '')
    .toLowerCase()
    .replace(/https?:\/\/\S+/g, ' ')
    .replace(/[^\p{L}\p{N}\s]/gu, ' ')
    .replace(/\s+/g, ' ')
    .trim();
  const userNormalized = comparable(userText);
  const answerNormalized = comparable(answer);
  const userWords = userNormalized ? userNormalized.split(' ') : [];
  const answerWords = answerNormalized ? answerNormalized.split(' ') : [];

  if (!isDirectGreeting(userText) && userNormalized &&
      (answerNormalized === userNormalized || answerNormalized.startsWith(userNormalized))) {
    return 'I understood. What would you like me to help you with?';
  }
  if (!isDirectGreeting(userText) && userWords.length >= 6 && answerWords.length >= 6) {
    const matched = userWords.filter(word => answerWords.includes(word)).length;
    const overlap = matched / userWords.length;
    const lengthRatio = answerWords.length / userWords.length;
    if (overlap >= 0.94 && lengthRatio >= 0.85 && lengthRatio <= 1.3) {
      return 'I understood. What would you like me to help you with?';
    }
  }

  if (!answer) {
    return isDirectGreeting(userText)
      ? 'Hi! What can I help you with?'
      : 'What would you like me to help you with?';
  }
  return answer;
}

async function sendMessage(text, options = {}) {
  const clean = text.trim();
  if (!clean || busy) return;
  if (!options.userBubbleReady) addMessage('user', clean);
  conversation.push({ role: 'user', content: clean });
  if (conversation.length > 25) conversation = [conversation[0], ...conversation.slice(-24)];
  input.value = '';
  resizeInput();
  busy = true;
  const requestController = new AbortController();
  activeChatAbortController = requestController;
  updateStopButtons();
  $('sendBtn').disabled = true;
  $('thinkingBar').classList.remove('hidden');
  setExpression('thinking');
  addMessage('assistant', '');
  const replyElement = messagesEl.lastElementChild.querySelector('p');
  try {
    // Hold raw tokens until the final reply has been checked for greetings and echoes.
    // This prevents a repeated "Hello" or a copy of the user's text flashing in the chat.
    const result = await streamChat(conversation.slice(-24), () => {}, requestController.signal);
    if (result.model) activeModel.textContent = result.model + (result.modelSource === 'auto' ? ' · AUTO' : ' · CONFIG');
    // Normalize once, then use the same final answer for chat history, display and TTS.
    const finalReply = normalizeAssistantReply(result.reply, clean);
    replyElement.textContent = finalReply;
    conversation.push({ role: 'assistant', content: finalReply });
    setExpression('happy');
    if ($('speakReplies').checked) speak(finalReply);
    else setTimeout(() => setExpression('neutral'), 1000);
  } catch (error) {
    if (error && error.name === 'AbortError') {
      replyElement.closest('.message-row')?.remove();
      setExpression('neutral');
      toast('Answer stopped.');
    } else {
      replyElement.textContent = 'I could not complete the Ollama request: ' + error.message;
      setExpression('concerned');
      toast(error.message);
    }
  } finally {
    busy = false;
    if (activeChatAbortController === requestController) activeChatAbortController = null;
    $('sendBtn').disabled = false;
    $('thinkingBar').classList.add('hidden');
    updateStopButtons();
  }
}
$('chatForm').addEventListener('submit', event => {
  event.preventDefault();
  unlockSpeech();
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

// Browser voice input/output. Voice capture is initialized before Ollama is queried.
function initSpeech() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (SpeechRecognition) {
    recognition = new SpeechRecognition();
    recognition.lang = navigator.language || 'en-US';
    recognition.continuous = false;
    recognition.interimResults = true;
    recognition.maxAlternatives = 1;
    recognition.onstart = () => {
      recognitionStarting = false;
      listening = true;
      $('micBtn').classList.add('listening');
      $('micLabel').textContent = 'LISTENING…';
      $('avatarState').textContent = 'Listening to you';
      syncHoloListenButton();
      setExpression('listening');
    };
    recognition.onresult = event => {
      let finalText = '', interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const transcript = event.results[i][0] && event.results[i][0].transcript
          ? event.results[i][0].transcript
          : '';
        if (event.results[i].isFinal) finalText += transcript;
        else interim += transcript;
      }
      const visibleTranscript = finalText.trim() || interim.trim();
      if (visibleTranscript) {
        $('micLabel').textContent = visibleTranscript;
        updateLiveTranscript(visibleTranscript);
      }
      if (finalText.trim()) {
        const committedText = finalText.trim();
        commitLiveTranscript(committedText);
        $('micLabel').textContent = 'SENDING…';
        voiceCommand(committedText, { userBubbleReady: true });
      }
    };
    recognition.onnomatch = () => {
      toast('I did not catch that. Please try speaking again.');
    };
    recognition.onerror = event => {
      recognitionStarting = false;
      const errors = {
        'not-allowed': 'Microphone permission is blocked. Allow microphone access for this site in your browser settings.',
        'service-not-allowed': 'This browser has blocked its speech-recognition service.',
        'audio-capture': 'No microphone is available. Check that your microphone is connected and enabled.',
        'network': 'The browser speech-recognition service needs a network connection.',
        'no-speech': 'No speech was detected. Try speaking closer to the microphone.',
        'language-not-supported': 'The browser does not support speech recognition for ' + recognition.lang + '.'
      };
      if (event.error !== 'aborted') toast(errors[event.error] || ('Speech recognition error: ' + event.error));
      resetListeningUi();
    };
    recognition.onend = () => {
      recognitionStarting = false;
      resetListeningUi();
    };
  } else {
    $('micBtn').disabled = true;
    $('holoListenBtn').disabled = true;
    $('micLabel').textContent = 'VOICE NOT SUPPORTED';
    $('holoListenBtn').textContent = 'UNAVAILABLE';
    $('micBtn').title = 'Use Chrome or Edge for browser speech recognition.';
    $('holoListenBtn').title = 'Use Chrome or Edge for browser speech recognition.';
    toast('Microphone speech recognition is not available in this browser. Open Holo in Chrome or Edge; text chat still works.');
  }
  loadVoices();
  if ('speechSynthesis' in window) speechSynthesis.onvoiceschanged = loadVoices;
}
function updateLiveTranscript(text) {
  liveTranscriptText = String(text || '').trim();
  if (!liveTranscriptText) return;

  if (!liveTranscriptRow) {
    liveTranscriptRow = document.createElement('div');
    liveTranscriptRow.className = 'message-row user voice-transcript-live';
    const content = document.createElement('div');
    content.className = 'message-content';
    liveTranscriptMeta = document.createElement('div');
    liveTranscriptMeta.className = 'message-meta';
    liveTranscriptMeta.textContent = 'YOU · LISTENING';
    liveTranscriptParagraph = document.createElement('p');
    content.append(liveTranscriptMeta, liveTranscriptParagraph);
    liveTranscriptRow.append(content);
    messagesEl.append(liveTranscriptRow);
  }

  liveTranscriptParagraph.textContent = liveTranscriptText;
  liveTranscriptRow.title = liveTranscriptText;
  messagesEl.scrollTop = messagesEl.scrollHeight;
  syncHoloListenButton();
}
function commitLiveTranscript(text) {
  const finalText = String(text || '').trim();
  if (!finalText) {
    clearLiveTranscript();
    return false;
  }
  if (!liveTranscriptRow) updateLiveTranscript(finalText);
  liveTranscriptParagraph.textContent = finalText;
  liveTranscriptMeta.textContent = 'YOU';
  liveTranscriptRow.classList.remove('voice-transcript-live');
  liveTranscriptRow.removeAttribute('title');
  liveTranscriptRow = null;
  liveTranscriptParagraph = null;
  liveTranscriptMeta = null;
  liveTranscriptText = '';
  syncHoloListenButton();
  return true;
}
function clearLiveTranscript() {
  if (liveTranscriptRow) liveTranscriptRow.remove();
  liveTranscriptRow = null;
  liveTranscriptParagraph = null;
  liveTranscriptMeta = null;
  liveTranscriptText = '';
  syncHoloListenButton();
}

function resetListeningUi() {
  listening = false;
  clearLiveTranscript();
  $('micBtn').classList.remove('listening');
  $('micLabel').textContent = 'TAP TO SPEAK';
  syncHoloListenButton();
  if (!speaking) {
    $('avatarState').textContent = 'Ready to talk';
    if (expression === 'listening') setExpression('neutral');
  }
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
      return (voiceLanguage === language ? 30 : 0) + (voice.default ? 4 : 0) + (voice.localService ? 2 : 0);
    };
    return score(b) - score(a);
  })[0] || null;
}
function loadVoices() {
  if (!('speechSynthesis' in window)) return;
  voices = speechSynthesis.getVoices();
  defaultSpeechVoice = chooseDefaultVoice();
  const select = $('voiceSelect');
  const previous = select.value;
  select.innerHTML = '';
  const autoLabel = defaultSpeechVoice ? 'Auto · ' + defaultSpeechVoice.name : 'Auto · system voice';
  select.add(new Option(autoLabel, 'auto'));
  voices.forEach((voice, i) => select.add(new Option(voice.name + ' · ' + voice.lang, String(i))));
  if (previous && previous !== 'auto' && voices[Number(previous)]) select.value = previous;
  else select.value = 'auto';
}
function syncHoloListenButton() {
  const button = $('holoListenBtn');
  if (!button) return;
  const active = listening || recognitionStarting;
  button.classList.toggle('listening', active);
  button.setAttribute('aria-pressed', String(active));
  button.setAttribute('aria-label', active ? 'Stop listening' : 'Start listening');
  const liveText = listening && liveTranscriptText ? liveTranscriptText : '';
  button.textContent = recognitionStarting ? 'STARTING…' : liveText || (listening ? 'LISTENING…' : 'LISTEN');
  button.title = liveText || (active ? 'Tap to stop listening' : 'Tap to start listening');
}

function toggleListening() {
  unlockSpeech();
  if (listening || recognitionStarting) stopListening();
  else startListening();
}
$('micBtn').addEventListener('click', toggleListening);
$('holoListenBtn').addEventListener('click', toggleListening);
$('holoExitBtn').addEventListener('click', () => setMode('3d'));
function startListening() {
  if (!recognition || recognitionStarting || listening) return;
  stopSpeech();
  const localHosts = ['localhost', '127.0.0.1', '::1'];
  if (!window.isSecureContext && !localHosts.includes(window.location.hostname)) {
    toast('Microphone access requires HTTPS. Open Holo through localhost or an HTTPS tunnel.');
    return;
  }
  recognition.lang = navigator.language || 'en-US';
  recognitionStarting = true;
  $('micLabel').textContent = 'STARTING…';
  syncHoloListenButton();
  // Start directly during the user's button gesture; pre-requesting getUserMedia
  // can consume that gesture and make browser speech recognition unreliable.
  try {
    recognition.start();
  } catch (error) {
    recognitionStarting = false;
    resetListeningUi();
    if (error && error.name === 'NotAllowedError') {
      toast('Microphone permission is blocked. Allow microphone access for this site in browser settings.');
    } else if (error && error.name === 'InvalidStateError') {
      toast('The microphone is already starting. Wait a moment and try again.');
    } else {
      toast('Could not start microphone: ' + (error.message || 'Check microphone permissions and browser support.'));
    }
  }
}
function stopListening() {
  if (recognition && (listening || recognitionStarting)) {
    try { recognition.stop(); } catch {}
  }
  recognitionStarting = false;
  resetListeningUi();
}
function voiceCommand(text, options = {}) {
  const command = text.toLowerCase().replace(/[.!?]/g, '').trim();
  if (/^(stop|stop talking|be quiet|silence)$/.test(command)) { stopAnswer(); return; }
  if (/^(go |switch to |turn on )?(hologram|hologram mode)$/.test(command)) { setMode('holo'); return toast('Hologram mode on.'); }
  if (/^(normal mode|3d mode|regular view)$/.test(command)) { setMode('3d'); return toast('3D view on.'); }
  if (/^(full screen|fullscreen|go fullscreen)$/.test(command)) return toggleFullscreen();
  if (/^(exit fullscreen|close fullscreen)$/.test(command)) return exitFullscreen();
  if (/^(clear chat|clear conversation)$/.test(command)) return $('clearBtn').click();
  if (/^(mute|mute voice|turn off voice)$/.test(command)) { $('speakReplies').checked = false; stopSpeech(); return toast('Spoken replies muted.'); }
  if (/^(unmute|enable voice|turn on voice)$/.test(command)) { $('speakReplies').checked = true; return toast('Spoken replies enabled.'); }
  sendMessage(text, options);
}
function prepareSpeechText(value) {
  return String(value || '')
    // Preserve readable link labels, but skip raw URLs, code and emoji decorations.
    .replace(/`{3}[\s\S]*?`{3}/g, ' ')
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
function splitSpeechIntoChunks(text, maxLength = 180) {
  const words = String(text || '').split(/\s+/).filter(Boolean);
  const chunks = [];
  let current = '';
  for (const word of words) {
    const next = current ? current + ' ' + word : word;
    if (next.length > maxLength && current) {
      chunks.push(current);
      current = word;
    } else {
      current = next;
    }
  }
  if (current) chunks.push(current);
  return chunks;
}
function unlockSpeech() {
  if (!('speechSynthesis' in window)) return;
  try {
    speechSynthesis.resume();
  } catch {}
}
function speak(text) {
  if (!('speechSynthesis' in window) || typeof SpeechSynthesisUtterance === 'undefined') {
    toast('This browser or device does not provide spoken output.');
    return false;
  }
  const cleanText = prepareSpeechText(text);
  if (!cleanText) return false;

  stopSpeech();
  const job = speechRequestId;
  const chunks = splitSpeechIntoChunks(cleanText);
  const selected = $('voiceSelect').value;
  const chosenVoice = selected && selected !== 'auto' ? voices[Number(selected)] : defaultSpeechVoice;
  let index = 0;

  const finish = () => {
    if (job !== speechRequestId) return;
    speaking = false;
    updateStopButtons();
    $('avatarState').textContent = listening ? 'Listening to you' : 'Ready to talk';
    if (!listening) setExpression('neutral');
  };

  const speakNext = () => {
    if (job !== speechRequestId) return;
    if (index >= chunks.length) {
      finish();
      return;
    }

    const utterance = new SpeechSynthesisUtterance(chunks[index++]);
    utterance.lang = (chosenVoice && chosenVoice.lang) || navigator.language || 'en-US';
    if (chosenVoice) utterance.voice = chosenVoice;
    utterance.rate = 0.96;
    utterance.pitch = 0.78;
    utterance.volume = 1;
    utterance.onstart = () => {
      if (job !== speechRequestId) return;
      speaking = true;
      $('avatarState').textContent = 'Speaking to you';
      setExpression('speaking');
    };
    utterance.onend = () => {
      if (job === speechRequestId) speakNext();
    };
    utterance.onerror = event => {
      if (job !== speechRequestId) return;
      finish();
      if (event.error !== 'canceled' && event.error !== 'interrupted') {
        toast('Spoken output failed (' + (event.error || 'unknown error') + '). Press TEST VOICE to check your device audio.');
      }
    };

    try {
      speechSynthesis.resume();
      speechSynthesis.speak(utterance);
      // A few mobile speech engines remain paused immediately after cancel().
      setTimeout(() => {
        if (job === speechRequestId) speechSynthesis.resume();
      }, 120);
    } catch (error) {
      finish();
      toast('Could not start spoken output: ' + (error.message || 'Check your device speech settings.'));
    }
  };

  speakNext();
  return true;
}
function updateStopButtons() {
  const enabled = busy || speaking;
  ['chatStopBtn', 'holoStopBtn', 'stopVoiceBtn'].forEach(id => {
    const button = $(id);
    if (button) button.disabled = !enabled;
  });
}
function stopAnswer() {
  const wasGenerating = Boolean(activeChatAbortController);
  const wasSpeaking = speaking;
  if (activeChatAbortController) activeChatAbortController.abort();
  stopSpeech();
  updateStopButtons();
  if (!wasGenerating) {
    toast(wasSpeaking ? 'Spoken answer stopped.' : 'No answer is currently playing.');
  }
}
$('chatStopBtn').addEventListener('click', stopAnswer);
$('holoStopBtn').addEventListener('click', stopAnswer);
$('stopVoiceBtn').addEventListener('click', stopAnswer);
updateStopButtons();

function stopSpeech() {
  speechRequestId += 1;
  if ('speechSynthesis' in window) {
    try {
      speechSynthesis.cancel();
      speechSynthesis.resume();
    } catch {}
  }
  speaking = false;
  updateStopButtons();
  if (!listening) $('avatarState').textContent = 'Ready to talk';
  if (expression === 'speaking') setExpression('neutral');
}
$('testVoiceBtn').addEventListener('click', () => {
  unlockSpeech();
  if (speak('Voice test. Holo is ready to speak.')) {
    toast('Voice test started. Check your device volume and selected speaker.');
  }
});


// Hologram layout and fullscreen.
$('mode3dBtn').addEventListener('click', () => setMode('3d'));
$('modeHoloBtn').addEventListener('click', () => setMode('holo'));
function setMode(next) {
  mode = next;
  const holo = next === 'holo';
  stage.classList.toggle('hologram', holo);
  $('holoCanvases').classList.toggle('hidden', !holo);
  $('holoHint').classList.add('hidden');
  $('mode3dBtn').classList.toggle('active', !holo);
  $('modeHoloBtn').classList.toggle('active', holo);
  $('avatarState').textContent = listening ? 'Listening to you' : (holo ? 'Four-sided hologram view' : 'Ready to talk');
  syncHoloListenButton();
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

// Procedural holographic android avatar with animated optics, voice states and a glowing reactor core.
const mat = (color, roughness = .65, metalness = 0) => new THREE.MeshStandardMaterial({ color, roughness, metalness });
const alloy = new THREE.MeshPhysicalMaterial({
  color: 0x91b7d0, metalness: .88, roughness: .23, clearcoat: .9, clearcoatRoughness: .18
});
const armor = new THREE.MeshPhysicalMaterial({
  color: 0x101d34, metalness: .78, roughness: .3, clearcoat: .65, clearcoatRoughness: .24
});
const visor = new THREE.MeshPhysicalMaterial({
  color: 0x061322, metalness: .58, roughness: .16, clearcoat: 1, clearcoatRoughness: .1
});
const cyanGlow = new THREE.MeshStandardMaterial({
  color: 0x3bdfff, emissive: 0x05a9e8, emissiveIntensity: 2.6, metalness: .28, roughness: .22
});
const iceGlow = new THREE.MeshBasicMaterial({ color: 0xd7fbff });
const shadow = mat(0x030914, .42, .55);
function sphere(parent, geo, material, position, scale) {
  const mesh = new THREE.Mesh(geo, material);
  mesh.position.set(...position);
  mesh.scale.set(...scale);
  parent.add(mesh);
  return mesh;
}
function addRing(parent, radius, tube, position, material, scale = [1, 1, 1]) {
  const ring = new THREE.Mesh(new THREE.TorusGeometry(radius, tube, 10, 72), material);
  ring.position.set(...position);
  ring.scale.set(...scale);
  parent.add(ring);
  return ring;
}
function initAvatar() {
  scene = new THREE.Scene();
  camera = new THREE.PerspectiveCamera(31, 1, .1, 50);
  camera.position.set(0, .22, 7.6);
  renderer = new THREE.WebGLRenderer({ canvas, alpha: true, antialias: true, powerPreference: 'high-performance' });
  renderer.setPixelRatio(Math.min(devicePixelRatio || 1, 1.7));
  renderer.outputColorSpace = THREE.SRGBColorSpace;
  renderer.toneMapping = THREE.ACESFilmicToneMapping;
  renderer.toneMappingExposure = 1.3;
  scene.add(new THREE.HemisphereLight(0x9bdcff, 0x07101e, 2.4));
  const key = new THREE.DirectionalLight(0x9deeff, 3.5); key.position.set(-3, 4, 6); scene.add(key);
  const fill = new THREE.PointLight(0x22cfff, 4, 12); fill.position.set(3, 1, 3); scene.add(fill);
  const rim = new THREE.PointLight(0x8468ff, 4.5, 10); rim.position.set(-2, 1, -2); scene.add(rim);

  const body = new THREE.Group(); scene.add(body); body.position.y = -1.02;
  torso = sphere(body, new THREE.SphereGeometry(1, 48, 36), armor, [0, -.65, -.08], [1.2, 1.08, .62]);
  sphere(body, new THREE.SphereGeometry(1, 40, 30), alloy, [0, -.51, .37], [.82, .59, .18]);
  sphere(body, new THREE.SphereGeometry(1, 36, 28), visor, [0, -.53, .52], [.63, .43, .12]);
  sphere(body, new THREE.CylinderGeometry(.22, .25, .52, 32), alloy, [0, .13, .02], [1, 1, 1]);
  const neckRing = addRing(body, .23, .025, [0, .34, .12], cyanGlow, [1, 1, 1]);
  neckRing.rotation.x = Math.PI / 2;

  for (const side of [-1, 1]) {
    sphere(body, new THREE.SphereGeometry(1, 32, 24), armor, [side * .94, -.31, -.05], [.4, .37, .47]);
    sphere(body, new THREE.SphereGeometry(1, 28, 20), alloy, [side * .98, -.29, .27], [.29, .25, .15]);
    sphere(body, new THREE.SphereGeometry(1, 20, 16), cyanGlow, [side * .98, -.29, .414], [.035, .16, .018]);
  }
  addRing(body, .2, .018, [0, -.44, .635], cyanGlow);
  coreGlow = sphere(body, new THREE.SphereGeometry(1, 32, 24), cyanGlow, [0, -.44, .64], [.13, .13, .045]);
  coreLight = new THREE.PointLight(0x22dfff, 1.6, 2.8);
  coreLight.position.set(0, -.43, .85);
  body.add(coreLight);
  for (const side of [-1, 1]) {
    sphere(body, new THREE.SphereGeometry(1, 20, 16), shadow, [side * .42, -.78, .53], [.17, .035, .02]);
  }

  head = new THREE.Group(); scene.add(head); head.position.set(0, .56, .05);
  sphere(head, new THREE.SphereGeometry(1, 64, 48), alloy, [0, 0, 0], [.75, .86, .65]);
  sphere(head, new THREE.SphereGeometry(1, 48, 36), visor, [0, -.015, .435], [.63, .72, .235]);
  addRing(head, .61, .023, [0, -.015, .575], cyanGlow, [1, 1.12, 1]);

  for (const side of [-1, 1]) {
    sphere(head, new THREE.SphereGeometry(1, 28, 20), armor, [side * .68, .02, .08], [.17, .29, .27]);
    sphere(head, new THREE.SphereGeometry(1, 20, 16), cyanGlow, [side * .755, .02, .21], [.035, .14, .045]);
  }

  eyes = []; brows = [];
  for (const side of [-1, 1]) {
    const eye = new THREE.Group();
    eye.position.set(side * .27, .14, .635);
    head.add(eye);
    eyes.push(eye);
    sphere(eye, new THREE.SphereGeometry(1, 28, 20), shadow, [0, 0, 0], [.16, .078, .045]);
    sphere(eye, new THREE.SphereGeometry(1, 28, 20), cyanGlow, [0, 0, .04], [.12, .035, .022]);
    sphere(eye, new THREE.SphereGeometry(1, 20, 16), iceGlow, [0, 0, .061], [.022, .022, .01]);
    const brow = sphere(head, new THREE.SphereGeometry(1, 20, 16), cyanGlow, [side * .27, .275, .625], [.13, .014, .018]);
    brows.push(brow);
  }

  sphere(head, new THREE.SphereGeometry(1, 24, 18), armor, [0, -.47, .49], [.3, .17, .12]);
  mouth = sphere(head, new THREE.SphereGeometry(1, 24, 16), cyanGlow, [0, -.36, .665], [.115, .014, .022]);
  const antennaStem = new THREE.Mesh(new THREE.CylinderGeometry(.012, .02, .16, 12), alloy);
  antennaStem.position.set(0, .88, -.02);
  head.add(antennaStem);
  sphere(head, new THREE.SphereGeometry(1, 20, 16), cyanGlow, [0, .98, -.02], [.045, .045, .045]);

  const ring = new THREE.Mesh(new THREE.TorusGeometry(1.05, .012, 8, 96), new THREE.MeshBasicMaterial({ color: 0x40bdec, transparent: true, opacity: .36 }));
  ring.rotation.x = -Math.PI / 2; ring.position.set(0, -2.18, 0); scene.add(ring);
  resizeAvatar();
  window.addEventListener('resize', resizeAvatar);
  window.addEventListener('orientationchange', () => setTimeout(resizeAvatar, 120));
  if (window.ResizeObserver) {
    const stageObserver = new ResizeObserver(() => requestAnimationFrame(resizeAvatar));
    stageObserver.observe(stage);
  }
  animate();
}
function getHologramCameraDistance(aspect, fovDegrees = 31) {
  const safeAspect = Math.max(0.05, Number(aspect) || 1);
  const tangent = Math.tan((fovDegrees * Math.PI / 180) / 2);
  const horizontalFit = 1.48 / (safeAspect * tangent);
  const verticalFit = 2.2 / tangent;
  return Math.max(8.3, horizontalFit, verticalFit);
}

function getHologramLayout(width, height) {
  const w = Math.max(1, Number(width) || 1);
  const h = Math.max(1, Number(height) || 1);

  // Each top/bottom face keeps the screen's aspect ratio. Left/right are the
  // same frame rotated by 90 degrees. These two limits guarantee:
  //   2 * sideWidth <= screenWidth
  //   topHeight <= the vertical gap before each side face
  const faceScale = Math.min(
    0.42,
    w / (2 * h),
    h / (w + 2 * h)
  ) * 0.98;

  const topWidth = w * faceScale;
  const topHeight = h * faceScale;
  const sideWidth = h * faceScale;
  const sideHeight = w * faceScale;

  return {
    width: w,
    height: h,
    scale: faceScale,
    faces: {
      'holo-top': {
        width: topWidth, height: topHeight,
        left: (w - topWidth) / 2, top: 0
      },
      'holo-right': {
        width: sideWidth, height: sideHeight,
        left: w - sideWidth, top: (h - sideHeight) / 2
      },
      'holo-bottom': {
        width: topWidth, height: topHeight,
        left: (w - topWidth) / 2, top: h - topHeight
      },
      'holo-left': {
        width: sideWidth, height: sideHeight,
        left: 0, top: (h - sideHeight) / 2
      }
    }
  };
}

function resizeAvatar() {
  if (!renderer) return;
  const rect = stage.getBoundingClientRect();
  const w = Math.max(1, rect.width), h = Math.max(1, rect.height);
  renderer.setSize(w, h, false);

  // Fit the full avatar inside portrait phones as well as landscape tablets
  // and PCs. The original fixed camera distance clipped the shoulders/body on
  // tall, narrow screens before the four reflections were drawn.
  camera.aspect = w / h;
  const cameraTargetY = -0.58;
  camera.position.set(0, cameraTargetY, getHologramCameraDistance(w / h, camera.fov));
  camera.lookAt(0, cameraTargetY, 0);
  camera.updateProjectionMatrix();

  const layout = getHologramLayout(w, h);
  const dpr = Math.min(devicePixelRatio || 1, 1.5);
  holoCopies.forEach(copy => {
    const name = ['holo-top', 'holo-right', 'holo-bottom', 'holo-left']
      .find(faceName => copy.classList.contains(faceName));
    const face = layout.faces[name];
    if (!face) return;

    copy.style.width = face.width + 'px';
    copy.style.height = face.height + 'px';
    copy.style.left = face.left + 'px';
    copy.style.top = face.top + 'px';
    copy.style.right = 'auto';
    copy.style.bottom = 'auto';
    copy.style.transform = 'none';
    copy.width = Math.max(1, Math.round(face.width * dpr));
    copy.height = Math.max(1, Math.round(face.height * dpr));
  });
}
function drawHologramFaces() {
  if (mode !== 'holo' || $('holoCanvases').classList.contains('hidden')) return;
  const sourceWidth = canvas.width;
  const sourceHeight = canvas.height;
  if (!sourceWidth || !sourceHeight) return;

  const rotations = {
    'holo-top': Math.PI,
    'holo-right': -Math.PI / 2,
    'holo-bottom': 0,
    'holo-left': Math.PI / 2
  };
  holoCopies.forEach(copy => {
    const ctx = copy.getContext('2d');
    if (!ctx || !copy.width || !copy.height) return;
    const name = Object.keys(rotations).find(faceName => copy.classList.contains(faceName));
    const angle = rotations[name] || 0;
    const quarterTurn = Math.abs(Math.sin(angle)) > 0.5;
    const scale = quarterTurn
      ? Math.min(copy.width / sourceHeight, copy.height / sourceWidth)
      : Math.min(copy.width / sourceWidth, copy.height / sourceHeight);

    ctx.clearRect(0, 0, copy.width, copy.height);
    ctx.save();
    ctx.translate(copy.width / 2, copy.height / 2);
    ctx.rotate(angle);
    ctx.scale(scale, scale);
    ctx.drawImage(canvas, -sourceWidth / 2, -sourceHeight / 2);
    ctx.restore();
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
  const shapes = { happy: [.14, .022], concerned: [.11, .012], speaking: [.115, .02], listening: [.115, .012], thinking: [.09, .012] };
  const shape = shapes[next] || [.115, .014];
  mouth.scale.set(shape[0], shape[1], .05);
}
function animate() {
  requestAnimationFrame(animate);
  if (!renderer) return;
  const t = clock.getElapsedTime();
  head.position.y = .56 + Math.sin(t * 1.45) * .025;
  head.rotation.y = Math.sin(t * .52) * .045;
  head.rotation.z = Math.sin(t * .8) * .012;
  torso.scale.y = 1.08 + Math.sin(t * 1.45) * .009;
  const corePulse = .92 + Math.sin(t * 2.1) * .08;
  if (coreGlow) coreGlow.scale.set(.13 * corePulse, .13 * corePulse, .045 * corePulse);
  if (coreLight) coreLight.intensity = 1.35 + Math.sin(t * 2.1) * .35;
  const blink = (t % 4.7 > 4.55 && t % 4.7 < 4.68) ? .12 : 1;
  eyes.forEach(eye => { eye.scale.y = blink; });
  if (expression === 'speaking') mouth.scale.y = .012 + Math.abs(Math.sin(t * 12)) * .035;
  else if (expression === 'happy') mouth.scale.y = .018 + Math.sin(t * 2) * .004;
  renderer.render(scene, camera);
  drawHologramFaces();
}
boot();
