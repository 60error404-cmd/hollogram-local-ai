'use strict';

(function installHoloMicrophoneTools(root) {
  function supportsAudioTrackRecognition(userAgent) {
    const ua = String(userAgent || '');
    // The selected-track overload is not available in the mobile browser
    // families listed here, even where ordinary SpeechRecognition exists.
    if (/Android|iPhone|iPad|iPod|CriOS|FxiOS|EdgiOS|OPiOS/i.test(ua)) return false;

    const edge = ua.match(/Edg\/(\d+)/);
    if (edge) return Number(edge[1]) >= 135;

    const opera = ua.match(/OPR\/(\d+)/);
    if (opera) return Number(opera[1]) >= 120;

    const chrome = ua.match(/(?:Chrome|Chromium)\/(\d+)/);
    if (chrome) return Number(chrome[1]) >= 135;

    const firefox = ua.match(/Firefox\/(\d+)/);
    if (firefox) return Number(firefox[1]) >= 160;

    return false;
  }

  function getUserMediaConstraints(deviceId) {
    const audio = {
      echoCancellation: true,
      noiseSuppression: true,
      autoGainControl: true
    };
    const id = String(deviceId || 'default');
    if (id !== 'default') audio.deviceId = { exact: id };
    return { audio, video: false };
  }

  function isLikelyBluetoothMicrophone(label) {
    return /bluetooth|wireless|airpods?|galaxy buds|pixel buds|hands[- ]free|wh[-_ ]?\d|wf[-_ ]?\d|jabra|headset/i.test(String(label || ''));
  }

  root.HoloMicrophone = Object.freeze({
    supportsAudioTrackRecognition,
    getUserMediaConstraints,
    isLikelyBluetoothMicrophone
  });
})(typeof window !== 'undefined' ? window : globalThis);
