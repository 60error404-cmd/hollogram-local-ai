'use strict';

const $ = id => document.getElementById(id);
const SYSTEM_PROMPT = 'You are Holo, a helpful conversational AI assistant. Answer the actual intent of the latest user message directly. Do not repeat, quote, narrate, or paraphrase the user message unless explicitly asked. Do not begin with a greeting unless the user is greeting you. Avoid filler. Give a useful, natural answer and ask one focused question only when essential information is missing. Never claim to have heard or seen something unless it was provided.';
const clientId = getClientId();
let conversation = [{ role: 'system', content: SYSTEM_PROMPT }];
let recognition = null;
let listening = false;
let recognitionStarting = false;
let busy = false;
let remoteBusy = false;
let activeController = null;
let selectedModel = null;
let liveText = '';

function getClientId() {
  try {
    let value = sessionStorage.getItem('holo-client-id');
    if (!value) {
      value = (crypto.randomUUID && crypto.randomUUID()) || ('holo-' + Math.random().toString(36).slice(2));
      sessionStorage.setItem('holo-client-id', value);
    }
    return value;
  } catch {
    return 'holo-' + Math.random().toString(36).slice(2);
  }
}
function toast(message) {
  const el = $('toast');
  el.textContent = message;
  el.classList.add('show');
  clearTimeout(toast.timer);
  toast.timer = setTimeout(() => el.classList.remove('show'), 3500);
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
function setStatus(text, active = false) {
  $('controllerStatus').textContent = text;
  $('controllerStatus').classList.toggle('listening', active);
}
function updateTranscript(text) {
  liveText = String(text || '').trim();
  $('transcriptText').textContent = liveText || 'Your recognized words will appear here…';
}
function updateButtons() {
  $('listenBtn').disabled = busy || remoteBusy;
  $('listenBtn').classList.toggle('listening', listening || recognitionStarting);
  $('listenBtn').innerHTML = (listening || recognitionStarting)
    ? '<span>◉</span><strong>STOP LISTENING</strong>'
    : '<span>◉</span><strong>START LISTENING</strong>';
  $('stopBtn').disabled = !(busy || remoteBusy);
}
function resetRecognitionUi() {
  listening = false;
  recognitionStarting = false;
  updateButtons();
  if (!busy) setStatus('READY TO LISTEN');
}
function initRecognition() {
  const SpeechRecognition = window.SpeechRecognition || window.webkitSpeechRecognition;
  if (!SpeechRecognition) {
    $('listenBtn').disabled = true;
    setStatus('VOICE RECOGNITION NOT SUPPORTED');
    $('permissionHint').textContent = 'This browser does not expose speech recognition. Try the latest Chrome or Edge browser. Text chat remains available on the main Holo page.';
    return;
  }
  recognition = new SpeechRecognition();
  recognition.lang = navigator.language || 'en-US';
  recognition.continuous = false;
  recognition.interimResults = true;
  recognition.maxAlternatives = 1;
  recognition.onstart = () => {
    recognitionStarting = false;
    listening = true;
    setStatus('LISTENING — SPEAK NOW', true);
    updateButtons();
  };
  recognition.onresult = event => {
    let interim = '';
    let finalText = '';
    for (let i = event.resultIndex; i < event.results.length; i++) {
      const transcript = event.results[i][0] && event.results[i][0].transcript || '';
      if (event.results[i].isFinal) finalText += transcript;
      else interim += transcript;
    }
    updateTranscript(finalText.trim() || interim.trim());
    if (finalText.trim()) {
      const text = finalText.trim();
      try { recognition.stop(); } catch {}
      listening = false;
      updateButtons();
      sendVoiceMessage(text);
    }
  };
  recognition.onerror = event => {
    const messages = {
      'not-allowed': 'Microphone permission is blocked. Allow microphone access in your browser settings.',
      'service-not-allowed': 'The browser speech service is unavailable.',
      'audio-capture': 'No working microphone was found.',
      'network': 'The speech recognition service needs a network connection.',
      'no-speech': 'No speech was detected. Try again.',
      'language-not-supported': 'Your browser does not support the selected recognition language.'
    };
    if (event.error !== 'aborted') toast(messages[event.error] || ('Speech recognition error: ' + event.error));
    resetRecognitionUi();
  };
  recognition.onend = () => resetRecognitionUi();
}
function startListening() {
  if (!recognition || busy || listening || recognitionStarting) return;
  if (!window.isSecureContext && !['localhost', '127.0.0.1', '::1'].includes(location.hostname)) {
    toast('Microphone access requires HTTPS. Open /c through an HTTPS tunnel.');
    return;
  }
  recognition.lang = navigator.language || 'en-US';
  recognitionStarting = true;
  setStatus('STARTING MICROPHONE…');
  updateButtons();
  try {
    recognition.start();
  } catch (error) {
    resetRecognitionUi();
    toast('Could not start the microphone: ' + (error.message || 'Check browser permissions.'));
  }
}
function stopListening() {
  if (recognition && (listening || recognitionStarting)) {
    try { recognition.stop(); } catch {}
  }
  resetRecognitionUi();
}
$('listenBtn').addEventListener('click', () => {
  if (listening || recognitionStarting) stopListening();
  else startListening();
});
$('stopBtn').addEventListener('click', stopAnswer);

function trimHistory(messages) {
  const system = messages.find(message => message.role === 'system') || { role: 'system', content: SYSTEM_PROMPT };
  return [system, ...messages.filter(message => message.role !== 'system').slice(-39)];
}
function normalizeReply(reply, userText) {
  let answer = String(reply || '').trim().replace(/^\s*(?:assistant|holo)\s*:\s*/i, '');
  if (!/^(hi|hello|hey)[.!?\s]*$/i.test(String(userText || '').trim())) {
    answer = answer.replace(/^(?:hello|hi|hey|greetings|howdy)(?:\s+there)?[\s,!.:-]*/i, '').trim();
  }
  return answer || 'I understood. What would you like me to help you with?';
}
async function streamChat(messages, signal) {
  const response = await fetch('/api/chat', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ messages, model: selectedModel || undefined, temperature: 0.35, clientId }),
    signal
  });
  if (!response.ok) {
    let data = {};
    try { data = await response.json(); } catch {}
    throw new Error(data.detail || 'Chat request failed (' + response.status + ').');
  }
  const reader = response.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  const result = { reply: '', done: false, model: null };
  function parseBlock(block) {
    const lines = block.split(/\r?\n/).filter(line => line.startsWith('data:')).map(line => line.slice(5).trim());
    if (!lines.length) return;
    const event = JSON.parse(lines.join('\n'));
    if (event.type === 'token') result.reply += event.content || '';
    if (event.type === 'done') { result.done = true; result.model = event.model || null; }
    if (event.type === 'error') throw new Error(event.message || 'Ollama returned an error.');
    if (event.type === 'stopped') {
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
      const block = buffer.slice(0, separator);
      buffer = buffer.slice(separator + 2);
      if (block.trim() && !block.trim().startsWith(':')) parseBlock(block);
    }
  }
  buffer += decoder.decode();
  if (buffer.trim() && !buffer.trim().startsWith(':')) parseBlock(buffer);
  if (!result.done) throw new Error('The connection closed before Holo finished replying.');
  return result;
}
async function sendVoiceMessage(text) {
  if (busy) return toast('Holo is already answering. Stop the current answer first.');
  busy = true;
  updateButtons();
  setStatus('SENDING TO HOLO…');
  $('replyCard').classList.add('hidden');
  conversation = trimHistory([...conversation, { role: 'user', content: text }]);
  const controller = new AbortController();
  activeController = controller;
  try {
    const result = await streamChat(conversation, controller.signal);
    const answer = normalizeReply(result.reply, text);
    conversation = trimHistory([...conversation, { role: 'assistant', content: answer }]);
    $('replyText').textContent = answer;
    $('replyCard').classList.remove('hidden');
    if (result.model) selectedModel = result.model;
    setStatus('MESSAGE SENT TO HOLO');
    updateTranscript(text);
  } catch (error) {
    if (error.name === 'AbortError') setStatus('ANSWER STOPPED');
    else {
      setStatus('REQUEST FAILED');
      toast(error.message);
    }
  } finally {
    busy = false;
    activeController = null;
    updateButtons();
    if (!listening) setStatus('READY TO LISTEN');
  }
}
async function stopAnswer() {
  if (activeController) activeController.abort();
  stopListening();
  try { await api('/api/stop', { method: 'POST', body: JSON.stringify({ clientId }) }); } catch {}
  setStatus('STOP REQUEST SENT');
  updateButtons();
}
async function boot() {
  initRecognition();
  try {
    const [session, models] = await Promise.all([api('/api/conversation'), api('/api/models')]);
    if (Array.isArray(session.messages) && session.messages.length) {
      conversation = trimHistory(session.messages);
    }
    selectedModel = session.model || models.model || (models.models && models.models[0]) || null;
    setStatus('READY TO LISTEN');
  } catch (error) {
    setStatus('OLLAMA CONNECTION ISSUE');
    toast(error.message);
  }
  const events = new EventSource('/api/events?clientId=' + encodeURIComponent(clientId));
  events.onmessage = event => {
    let data;
    try { data = JSON.parse(event.data); } catch { return; }
    if (data.type === 'remote-user') { remoteBusy = true; updateButtons(); setStatus('HOLO IS PROCESSING A MESSAGE'); }
    if (data.type === 'remote-stopped') { remoteBusy = false; updateButtons(); setStatus('ANSWER STOPPED FROM MAIN DISPLAY'); }
    if (data.type === 'remote-error') { remoteBusy = false; updateButtons(); setStatus('MAIN DISPLAY REQUEST FAILED'); }
    if (data.type === 'remote-assistant') { remoteBusy = false; updateButtons(); setStatus('HOLO REPLIED ON MAIN DISPLAY'); }
    if (data.type === 'conversation-sync' && Array.isArray(data.messages)) {
      conversation = trimHistory(data.messages);
    }
  };
}
boot();
