'use strict';

const $ = id => document.getElementById(id);
const SYSTEM_PROMPT = 'You are Holo, a helpful conversational AI assistant. Answer the actual intent of the latest user message directly. Do not repeat, quote, narrate, or paraphrase the user message unless explicitly asked. Do not begin with a greeting unless the user is greeting you. Avoid filler. Give a useful, natural answer and ask one focused question only when essential information is missing. Never claim to have heard or seen something unless it was provided.';
const clientId = getClientId();
const microphoneTools = window.HoloMicrophone;
let conversation = [{ role: 'system', content: SYSTEM_PROMPT }];
let recognition = null;
let listening = false;
let recognitionStarting = false;
let busy = false;
let remoteBusy = false;
let activeController = null;
let selectedModel = null;
let liveText = '';
let microphoneDevices = [];
let selectedMicrophoneId = 'default';
let recognitionMicrophoneStream = null;
let microphoneTestStream = null;
let microphoneTestContext = null;
let microphoneTestFrame = 0;
let microphoneTestRunning = false;

function getClientId() {
  return (window.crypto && crypto.randomUUID && crypto.randomUUID()) ||
    ('holo-' + Math.random().toString(36).slice(2));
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
  const locked = busy || remoteBusy;
  $('listenBtn').disabled = locked;
  $('listenBtn').classList.toggle('listening', listening || recognitionStarting);
  $('listenBtn').innerHTML = (listening || recognitionStarting)
    ? '<span>◉</span><strong>STOP LISTENING</strong>'
    : '<span>◉</span><strong>START LISTENING</strong>';
  $('stopBtn').disabled = !(busy || remoteBusy);
  $('testMicBtn').disabled = locked || listening || recognitionStarting;
  $('enableMicsBtn').disabled = locked || listening || recognitionStarting;
  $('microphoneSelect').disabled = locked || listening || recognitionStarting;
}
function isSecureMicrophoneContext() {
  return Boolean(window.isSecureContext ||
    ['localhost', '127.0.0.1', '::1'].includes(location.hostname));
}
function mediaDevicesAvailable() {
  return Boolean(navigator.mediaDevices &&
    typeof navigator.mediaDevices.getUserMedia === 'function' &&
    typeof navigator.mediaDevices.enumerateDevices === 'function');
}
function supportsSpeechRecognitionAudioTrack() {
  return Boolean(microphoneTools &&
    microphoneTools.supportsAudioTrackRecognition(navigator.userAgent || ''));
}
function getSavedMicrophoneId() {
  try { return localStorage.getItem('holo-microphone-device') || 'default'; }
  catch { return 'default'; }
}
function saveMicrophoneId(deviceId) {
  try { localStorage.setItem('holo-microphone-device', deviceId); } catch {}
}
function isLikelyBluetoothMicrophone(label) {
  return Boolean(microphoneTools && microphoneTools.isLikelyBluetoothMicrophone(label));
}
function getSelectedMicrophone() {
  return microphoneDevices.find(device => (device.deviceId || 'default') === selectedMicrophoneId) || null;
}
function describeMicrophone(device, index) {
  const label = (device.label || '').trim();
  if (!label) return 'Microphone ' + (index + 1) + ' (name hidden until permission)';
  if (isLikelyBluetoothMicrophone(label)) return label + ' · wireless/headset';
  return label;
}
function releaseStream(stream) {
  if (!stream) return;
  for (const track of stream.getTracks()) {
    try { track.stop(); } catch {}
  }
}
function releaseRecognitionMicrophone() {
  if (recognitionMicrophoneStream) {
    releaseStream(recognitionMicrophoneStream);
    recognitionMicrophoneStream = null;
  }
}
function resetMeter() {
  $('micMeterFill').style.width = '0%';
  $('micLevelValue').textContent = '0%';
  const meter = $('micMeterFill').parentElement;
  if (meter) meter.setAttribute('aria-valuenow', '0');
}
function setMicrophoneHelp(message) {
  $('micHelp').textContent = message;
}
function updateDeviceStatus() {
  const selected = getSelectedMicrophone();
  const status = $('micDeviceStatus');
  if (selected && selected.label) {
    status.textContent = isLikelyBluetoothMicrophone(selected.label) ? 'WIRELESS INPUT' : 'INPUT SELECTED';
    status.classList.add('connected');
  } else if (selectedMicrophoneId === 'default') {
    status.textContent = 'SYSTEM DEFAULT';
    status.classList.remove('connected');
  } else {
    status.textContent = 'DEVICE NOT FOUND';
    status.classList.remove('connected');
  }
}
async function enumerateMicrophones() {
  if (!mediaDevicesAvailable()) {
    setMicrophoneHelp('This browser does not expose microphone device selection. Try a current Chrome or Edge browser over HTTPS.');
    $('microphoneSelect').innerHTML = '<option value="default">System default microphone</option>';
    return [];
  }
  const devices = await navigator.mediaDevices.enumerateDevices();
  microphoneDevices = devices.filter(device => device.kind === 'audioinput');
  const select = $('microphoneSelect');
  select.innerHTML = '';
  if (!microphoneDevices.length) {
    select.add(new Option('No microphone devices were found', 'default'));
    selectedMicrophoneId = 'default';
    updateDeviceStatus();
    return [];
  }

  const hasDefault = microphoneDevices.some(device => !device.deviceId || device.deviceId === 'default');
  if (!hasDefault) {
    select.add(new Option('System default microphone', 'default'));
  }
  microphoneDevices.forEach((device, index) => {
    const value = device.deviceId || 'default';
    const label = describeMicrophone(device, index);
    if (value === 'default' && hasDefault) {
      select.add(new Option('System default · ' + label, value));
    } else if (value !== 'default') {
      select.add(new Option(label, value));
    }
  });

  const selectedStillExists = selectedMicrophoneId === 'default' ||
    microphoneDevices.some(device => device.deviceId === selectedMicrophoneId);
  if (!selectedStillExists) selectedMicrophoneId = 'default';
  select.value = selectedMicrophoneId;
  if (!select.value) {
    selectedMicrophoneId = 'default';
    select.value = 'default';
  }
  updateDeviceStatus();
  return microphoneDevices;
}
async function requestMicrophonePermission() {
  if (!isSecureMicrophoneContext()) {
    throw new Error('Microphone access requires HTTPS, or localhost on the same device.');
  }
  if (!mediaDevicesAvailable()) {
    throw new Error('This browser does not support microphone device selection.');
  }
  // A short permission probe lets the browser reveal device labels. Stop it
  // immediately so this does not leave the microphone active in the background.
  const permissionStream = await navigator.mediaDevices.getUserMedia({ audio: true, video: false });
  releaseStream(permissionStream);
  await enumerateMicrophones();
}
async function acquireSelectedMicrophone() {
  if (!mediaDevicesAvailable()) throw new Error('This browser cannot open a selectable microphone.');
  if (!isSecureMicrophoneContext()) {
    throw new Error('Microphone access requires HTTPS, or localhost on the same device.');
  }
  if (!microphoneTools) throw new Error('The microphone compatibility helper did not load. Reload /c and try again.');
  const constraints = microphoneTools.getUserMediaConstraints(selectedMicrophoneId);
  const stream = await navigator.mediaDevices.getUserMedia(constraints);
  const track = stream.getAudioTracks()[0];
  if (!track || track.kind !== 'audio' || track.readyState !== 'live') {
    releaseStream(stream);
    throw new Error('The selected device did not provide a live microphone audio track.');
  }
  if (selectedMicrophoneId !== 'default') {
    const actualId = track.getSettings && track.getSettings().deviceId;
    if (actualId && actualId !== selectedMicrophoneId) {
      releaseStream(stream);
      throw new Error('The browser opened a different microphone. Refresh the device list and select again.');
    }
  }
  return stream;
}
async function refreshMicrophoneDevices() {
  try {
    await requestMicrophonePermission();
    setMicrophoneHelp('Microphones are available. Pair a Bluetooth headset in system settings, then refresh this list if it does not appear.');
    toast('Microphone devices refreshed.');
  } catch (error) {
    setMicrophoneHelp(error.message);
    toast(error.message);
  }
}
function stopMicrophoneTest() {
  microphoneTestRunning = false;
  if (microphoneTestFrame) cancelAnimationFrame(microphoneTestFrame);
  microphoneTestFrame = 0;
  if (microphoneTestContext) {
    try { microphoneTestContext.close(); } catch {}
    microphoneTestContext = null;
  }
  if (microphoneTestStream) {
    releaseStream(microphoneTestStream);
    microphoneTestStream = null;
  }
  $('testMicBtn').textContent = 'TEST MIC';
  $('testMicBtn').classList.remove('active');
  resetMeter();
}
async function startMicrophoneTest() {
  stopMicrophoneTest();
  try {
    microphoneTestStream = await acquireSelectedMicrophone();
    const AudioContextClass = window.AudioContext || window.webkitAudioContext;
    if (!AudioContextClass) {
      stopMicrophoneTest();
      throw new Error('Live input testing is not supported by this browser.');
    }
    microphoneTestContext = new AudioContextClass();
    await microphoneTestContext.resume();
    const source = microphoneTestContext.createMediaStreamSource(microphoneTestStream);
    const analyser = microphoneTestContext.createAnalyser();
    analyser.fftSize = 512;
    source.connect(analyser);
    const samples = new Uint8Array(analyser.fftSize);
    microphoneTestRunning = true;
    $('testMicBtn').textContent = 'STOP MIC TEST';
    $('testMicBtn').classList.add('active');
    setMicrophoneHelp('Speak into the selected microphone. The level meter should move. This test stays in your browser and is not sent to Ollama.');
    const track = microphoneTestStream.getAudioTracks()[0];
    track.addEventListener('ended', () => {
      if (microphoneTestRunning) {
        stopMicrophoneTest();
        setMicrophoneHelp('The microphone disconnected. Reconnect it in Bluetooth settings and refresh the device list.');
      }
    }, { once: true });

    const drawLevel = () => {
      if (!microphoneTestRunning || !microphoneTestContext) return;
      analyser.getByteTimeDomainData(samples);
      let sum = 0;
      for (let i = 0; i < samples.length; i++) {
        const value = (samples[i] - 128) / 128;
        sum += value * value;
      }
      const rms = Math.sqrt(sum / samples.length);
      const percent = Math.min(100, Math.round(rms * 230));
      $('micMeterFill').style.width = percent + '%';
      $('micLevelValue').textContent = percent + '%';
      $('micMeterFill').parentElement.setAttribute('aria-valuenow', String(percent));
      microphoneTestFrame = requestAnimationFrame(drawLevel);
    };
    drawLevel();
    updateButtons();
  } catch (error) {
    stopMicrophoneTest();
    setMicrophoneHelp(error.message);
    toast(error.message);
  }
}
function resetRecognitionUi() {
  listening = false;
  recognitionStarting = false;
  releaseRecognitionMicrophone();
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
      'audio-capture': 'No working microphone was found. Check that the selected Bluetooth microphone is connected.',
      'network': 'The speech recognition service needs a network connection.',
      'no-speech': 'No speech was detected. Try again.',
      'language-not-supported': 'Your browser does not support the selected recognition language.'
    };
    if (event.error !== 'aborted') toast(messages[event.error] || ('Speech recognition error: ' + event.error));
    resetRecognitionUi();
  };
  recognition.onend = () => resetRecognitionUi();
}
async function startListening() {
  if (!recognition || busy || listening || recognitionStarting) return;
  if (!isSecureMicrophoneContext()) {
    toast('Microphone access requires HTTPS. Open /c through an HTTPS tunnel.');
    return;
  }
  stopMicrophoneTest();
  recognition.lang = navigator.language || 'en-US';
  recognitionStarting = true;
  setStatus('STARTING MICROPHONE…');
  updateButtons();

  try {
    let microphoneTrack = null;
    if (supportsSpeechRecognitionAudioTrack()) {
      // On supported browsers, pass the exact selected device track to the
      // speech recognizer rather than letting it choose another microphone.
      recognitionMicrophoneStream = await acquireSelectedMicrophone();
      microphoneTrack = recognitionMicrophoneStream.getAudioTracks()[0];
    } else if (selectedMicrophoneId !== 'default') {
      throw new Error('This browser cannot route a specifically selected microphone into speech recognition. Use desktop Chrome/Edge 135+, or set your Bluetooth headset as the system default microphone and choose System default here.');
    }
    if (!recognitionStarting) {
      releaseRecognitionMicrophone();
      return;
    }
    if (microphoneTrack) recognition.start(microphoneTrack);
    else recognition.start();
  } catch (error) {
    resetRecognitionUi();
    const detail = error && error.name === 'OverconstrainedError'
      ? 'The selected microphone is no longer available. Reconnect it and refresh the device list.'
      : (error.message || 'Check microphone permissions and try again.');
    setMicrophoneHelp(detail);
    toast('Could not start the selected microphone: ' + detail);
  }
}
function stopListening() {
  recognitionStarting = false;
  if (recognition && listening) {
    try { recognition.stop(); } catch {}
  } else {
    resetRecognitionUi();
  }
}
$('listenBtn').addEventListener('click', () => {
  if (listening || recognitionStarting) stopListening();
  else startListening();
});
$('stopBtn').addEventListener('click', stopAnswer);
$('enableMicsBtn').addEventListener('click', refreshMicrophoneDevices);
$('testMicBtn').addEventListener('click', () => {
  if (microphoneTestRunning) stopMicrophoneTest();
  else startMicrophoneTest();
});
$('microphoneSelect').addEventListener('change', () => {
  if (listening || recognitionStarting) stopListening();
  stopMicrophoneTest();
  selectedMicrophoneId = $('microphoneSelect').value || 'default';
  saveMicrophoneId(selectedMicrophoneId);
  updateDeviceStatus();
  const selected = getSelectedMicrophone();
  if (selectedMicrophoneId !== 'default' && !supportsSpeechRecognitionAudioTrack()) {
    setMicrophoneHelp('This browser can test the selected microphone, but cannot route it directly to speech recognition. Set this headset as your system default input, choose System default here, or use desktop Chrome/Edge 135+.');
  } else if (selected && isLikelyBluetoothMicrophone(selected.label)) {
    setMicrophoneHelp('Wireless/headset microphone selected. Test it before starting recognition.');
  } else {
    setMicrophoneHelp('Selected input: ' + (selected && selected.label ? selected.label : 'system default microphone') + '. Test it before starting recognition.');
  }
});
if (navigator.mediaDevices && typeof navigator.mediaDevices.addEventListener === 'function') {
  navigator.mediaDevices.addEventListener('devicechange', async () => {
    const previousId = selectedMicrophoneId;
    try {
      await enumerateMicrophones();
      if (previousId !== selectedMicrophoneId) {
        saveMicrophoneId(selectedMicrophoneId);
        setMicrophoneHelp('The selected microphone disconnected. Holo switched to the system default. Choose your headset again after reconnecting it.');
        toast('Microphone device list changed.');
      } else {
        setMicrophoneHelp('Microphone devices updated.');
      }
    } catch (error) {
      setMicrophoneHelp('Could not refresh microphones: ' + error.message);
    }
  });
}
window.addEventListener('beforeunload', () => {
  releaseRecognitionMicrophone();
  stopMicrophoneTest();
});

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
  try {
    const result = await api('/api/stop', { method: 'POST', body: JSON.stringify({ clientId }) });
    if (result.stopped && remoteBusy) remoteBusy = false;
  } catch {}
  setStatus('STOP REQUEST SENT');
  updateButtons();
}
async function boot() {
  selectedMicrophoneId = getSavedMicrophoneId();
  initRecognition();
  try {
    await enumerateMicrophones();
  } catch (error) {
    setMicrophoneHelp('Microphone list is not available yet. Use ENABLE / REFRESH DEVICES after allowing microphone access.');
  }
  if (!supportsSpeechRecognitionAudioTrack()) {
    setMicrophoneHelp('Pair your Bluetooth microphone in system settings. This browser can test it, but speech recognition uses the system default input; set your headset as the system default or use desktop Chrome/Edge 135+ for direct device selection.');
  } else {
    setMicrophoneHelp('Pair your Bluetooth microphone in system Bluetooth settings, then choose ENABLE / REFRESH DEVICES to reveal it here.');
  }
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
    if (data.type === 'model-sync' && data.model) selectedModel = data.model;
    if (data.type === 'remote-stopped') { remoteBusy = false; updateButtons(); setStatus('ANSWER STOPPED FROM MAIN DISPLAY'); }
    if (data.type === 'remote-error') { remoteBusy = false; updateButtons(); setStatus('MAIN DISPLAY REQUEST FAILED'); }
    if (data.type === 'remote-assistant') { remoteBusy = false; updateButtons(); setStatus('HOLO REPLIED ON MAIN DISPLAY'); }
    if (data.type === 'conversation-sync' && Array.isArray(data.messages)) {
      conversation = trimHistory(data.messages);
    }
  };
}
boot();
