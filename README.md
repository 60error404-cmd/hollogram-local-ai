<div align="center">

# ✦ HOLO — Local AI Companion

**A holographic interface for your own Ollama-powered assistant.**

A violet wireframe avatar, a minimal black neon workspace, live chat, spoken replies, and a separate voice console — all running from your own Holo server.

[![Node.js](https://img.shields.io/badge/Node.js-20%2B-339933?logo=nodedotjs&logoColor=white)](https://nodejs.org/)
[![Ollama](https://img.shields.io/badge/AI-Ollama-black?logo=ollama)](https://ollama.com/)
[![License: MIT](https://img.shields.io/badge/License-MIT-8b5cf6.svg)](LICENSE)
[![Windows and Linux](https://img.shields.io/badge/Platforms-Windows%20%7C%20Linux-5264ae)](#quick-start)
[![Holo checks](https://github.com/60error404-cmd/hollogram-local-ai/actions/workflows/ci.yml/badge.svg)](https://github.com/60error404-cmd/hollogram-local-ai/actions/workflows/ci.yml)

<br>

<a href="https://nowpayments.io/donation?api_key=b9dd6aa0-47e5-4831-8e27-545f1decf8fa" target="_blank" rel="noreferrer noopener">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://nowpayments.io/images/embeds/donation-button-white.svg">
    <img src="https://nowpayments.io/images/embeds/donation-button-black.svg" alt="Donate cryptocurrency to support Holo" width="190">
  </picture>
</a>

<sub>Built for local AI. Your Ollama model stays yours.</sub>

</div>

---

## ✦ What is Holo?

Holo is a local-first AI assistant interface powered by [Ollama](https://ollama.com/). It combines a procedural Three.js wireframe human avatar with a chat workspace and browser-based speech features.

The main screen is designed to stay visible as the hologram display. Microphone controls live on a separate companion page at **<code>/c</code>**, so you can keep the avatar on one screen and use a phone or another browser tab as the voice controller.

**No app account, password, API key, or cloud AI subscription is required.** You provide the Ollama server and the model you want to run.

## ✨ Highlights

| Feature | Description |
|---|---|
| **Wireframe hologram** | A purple human bust generated locally with Three.js. If WebGL is unavailable, a built-in animated SVG wireframe avatar is shown instead. |
| **Black neon interface** | A full black workspace with violet and blue accents, responsive panels, and fullscreen avatar mode. |
| **Separate voice console** | Open <code>/c</code> on a phone or another device while the main display stays on <code>/</code>. |
| **Bluetooth microphone input** | Select a paired Bluetooth headset microphone, test its input level, and use the selected audio track on supported browsers. |
| **Ollama model picker** | Detect installed Ollama models and choose the model from the main interface. |
| **Live chat streaming** | Replies arrive as the model generates them. |
| **Spoken replies** | Uses the browser's installed speech voices, with a lower-pitched delivery profile, direct test playback and visible error diagnostics. |
| **Animated speaking face** | The avatar's lips animate while Holo speaks, with word-boundary events adding timing cues when the browser provides them. |
| **Hologram speech bubble** | The current assistant reply appears beside the avatar while Hologram mode is active. |
| **Shared conversation** | Voice-console messages appear in the main Holo session through the server event stream. |
| **Real stop control** | STOP cancels the active upstream Ollama request as well as the browser response. |
| **Windows and Linux** | Node.js application. Python is not required. |
| **No built-in login** | Holo opens directly; protect remote access at your tunnel, VPN, or reverse proxy. |

## 🚀 Quick start

### 1. Install the requirements

- **Node.js 20 or newer** with npm: [nodejs.org](https://nodejs.org/)
- **Ollama** installed on the same computer or on a private network host: [ollama.com/download](https://ollama.com/download)
- A modern browser. Current Chrome or Edge is recommended for the voice console.

### 2. Download a model

Open a terminal and download a chat-capable model. Example:

~~~bash
ollama pull qwen3:4b
~~~

Test it:

~~~bash
ollama run qwen3:4b
~~~

Send a message, then enter <code>/bye</code>. You can choose another model from the [Ollama model library](https://ollama.com/library).

### 3. Get Holo

~~~bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
npm install
~~~

### 4. Configure Holo

Create your local environment file.

**Linux**
~~~bash
cp .env.example .env
nano .env
~~~

**Windows PowerShell**
~~~powershell
Copy-Item .env.example .env
notepad .env
~~~

Use these settings for Ollama running on the same computer:

~~~env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
HOST=0.0.0.0
PORT=8000
~~~

Leave <code>OLLAMA_MODEL</code> blank to let Holo select the first model returned by Ollama. You can also choose any installed model from the model selector in the main Holo interface.

### 5. Start Holo

~~~bash
npm start
~~~

The terminal prints the two local addresses:

<div align="center">

| Page | Open |
|---|---|
| **Main hologram and chat** | <a href="http://localhost:8000"><strong>http://localhost:8000</strong></a> |
| **Separate voice console** | <a href="http://localhost:8000/c"><strong>http://localhost:8000/c</strong></a> |

</div>

Open the main page on the display you want to keep showing the avatar. Open the voice console on your phone or another device to use its microphone.

## 🔊 Voice output and hologram speech

On the main display, **Speak replies** is enabled by default. Holo uses the speech voices installed or exposed by your browser and operating system.

- Use **TEST VOICE** before chatting to confirm that your speakers and browser speech engine are working. The test starts directly from your click rather than waiting on a timer.
- The **VOICE** selector lets you choose an available system voice. If the voice list is still loading, Holo falls back to the operating system's default voice.
- If the browser reports **NO SYSTEM VOICES**, your browser cannot currently see an installed speech engine. Check that the operating system has a text-to-speech voice installed, then reload Holo. This is different from Ollama: Ollama generates the text, while the browser/OS speaks it.
- The voice status shows when speech starts, finishes, or fails. If it reports that speech did not start, check the computer's output device, volume, and browser voice settings.
- While Holo speaks, the wireframe mouth opens and closes. Browsers that provide word-boundary events also influence the animation timing.
- Select **HOLOGRAM** to switch the avatar stage to a pure-black projection background. The current assistant reply appears in the speech bubble beside the avatar.

Speech playback is provided by the browser's Web Speech synthesis implementation; Holo does not bundle a separate cloud voice service. Available voices and sound output therefore depend on the browser and operating system.

### Linux Mint / Ubuntu: browser reports no voices

Some Linux browser installations expose the speech API but do not have a speech-dispatcher service and speech engine available. Install the system components:

~~~bash
sudo apt update
sudo apt install speech-dispatcher espeak-ng
~~~

Test the system voice outside Holo:

~~~bash
spd-say "Holo voice test"
~~~

Then close every browser window completely, reopen the browser, open Holo and press **TEST VOICE** again. If `spd-say` is silent too, fix the operating-system audio/speech service before troubleshooting Holo.

## 🎙 Separate voice console (<code>/c</code>)

The voice console is a separate page served by the same Holo process.

- Main display: **<code>http://localhost:8000</code>**
- Voice console: **<code>http://localhost:8000/c</code>**

The console uses browser speech recognition to turn speech into text. It sends that text to Holo's <code>/api/chat</code> endpoint. Holo broadcasts the incoming message and finished reply to the main display, so the avatar screen does not need its own microphone button.

## 🎧 Bluetooth microphone setup

Holo can use a Bluetooth headset or microphone that has already been paired with the device running the <code>/c</code> page.

**Important:** Pairing is handled by Windows, Linux, Android, iOS, or your device's Bluetooth settings. A normal browser page cannot pair a Bluetooth audio headset itself. After pairing, the operating system exposes its microphone to the browser.

### Connect and select a Bluetooth microphone

1. Pair and connect the Bluetooth headset in your device's normal Bluetooth settings.
2. Open Holo's voice console: <code>http://localhost:8000/c</code>, or the HTTPS tunnel version.
3. Select **ENABLE / REFRESH DEVICES** and allow microphone access when the browser asks.
4. Open **MICROPHONE DEVICE** and choose the headset's microphone. Look for a label containing the headset name or a wireless/headset hint.
5. Press **TEST MIC** and speak. The input-level meter should move when the selected microphone receives sound.
6. Stop the test, then press **START LISTENING** and speak to Holo.

The selected microphone must be paired with the same device on which the browser displaying <code>/c</code> is running. For example, when you open <code>/c</code> on your phone, pair the headset with that phone. When you open <code>/c</code> on your computer, pair it with the computer.

### Browser support and fallback

- **Desktop Chrome 135+ and Edge 135+** support sending the selected microphone audio track directly to speech recognition. Current compatible Opera and Firefox releases may also support it.
- On browsers that do not support selected-track speech recognition, Holo will not pretend that a non-default microphone is being used. Choose **System default microphone** and, in your operating system's sound settings, make the Bluetooth headset microphone the default input.
- Microphone device names may remain hidden until you grant microphone permission. Use **ENABLE / REFRESH DEVICES** again after connecting or disconnecting a headset.
- Bluetooth audio devices can disconnect or change their input profile. Reconnect the headset, refresh the device list, and test it again.
- The input-level test runs in the browser. Speech recognition itself is still provided by the browser and may use its own online recognition service.
- Technical references: [select a microphone audio track for speech recognition](https://developer.mozilla.org/en-US/docs/Web/API/SpeechRecognition/start), [list available microphones](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/enumerateDevices), and [request microphone access](https://developer.mozilla.org/en-US/docs/Web/API/MediaDevices/getUserMedia).

If the Bluetooth headset appears only as an audio output, check the operating system's sound settings and select its microphone/input profile. Some headsets expose separate playback and hands-free microphone entries.

### Using a Cloudflare Tunnel

A tunnel makes both pages available through the same HTTPS hostname.

1. Start Holo with <code>npm start</code>.
2. Install <code>cloudflared</code>: [Cloudflare Tunnel downloads](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/).
3. Open another terminal and run:

   ~~~bash
   cloudflared tunnel --url http://localhost:8000
   ~~~

4. Cloudflare prints an HTTPS address. Copy the hostname it gives you.

For example, if the tunnel address is <code>https://your-holo-name.trycloudflare.com</code>, use:

| Page | Tunnel URL |
|---|---|
| Main display | <a href="https://your-holo-name.trycloudflare.com"><strong>https://your-holo-name.trycloudflare.com</strong></a> |
| Voice console | <a href="https://your-holo-name.trycloudflare.com/c"><strong>https://your-holo-name.trycloudflare.com/c</strong></a> |

Replace <code>your-holo-name</code> with the actual hostname printed by Cloudflare. Quick Tunnel addresses are temporary and may change after restarting the tunnel.

**Tip:** Keep the main page on the screen used for the hologram display, and open <code>/c</code> on your phone. The voice console must remain open and active while using browser speech recognition; some browsers pause microphone recognition when a tab is backgrounded.

## 🧩 Configuration

Holo reads the <code>.env</code> file from the project root.

| Variable | Default | Purpose |
|---|---|---|
| <code>OLLAMA_BASE_URL</code> | <code>http://127.0.0.1:11434</code> | Base URL of the Ollama API. |
| <code>OLLAMA_MODEL</code> | blank | Optional preferred model. Blank enables automatic model discovery. |
| <code>HOST</code> | <code>0.0.0.0</code> | Network interface used by the Holo web server. |
| <code>PORT</code> | <code>8000</code> | Port used by the Holo web server. |

### Ollama on another computer

Use the private network address of the computer running Ollama. For example:

~~~env
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_MODEL=
HOST=0.0.0.0
PORT=8000
~~~

Configure Ollama and the host firewall to accept requests only from trusted devices. Do not expose Ollama's port <code>11434</code> directly to the public internet.

## 🖥 Platform setup

### Linux

The repository includes a launcher:

~~~bash
bash start-linux.sh
~~~

It checks Node.js/npm, creates <code>.env</code> from <code>.env.example</code> when needed, installs npm dependencies, and starts Holo.

### Windows

Double-click <code>start-windows.bat</code>, or run this in PowerShell:

~~~powershell
./start-windows.ps1
~~~

The Windows launchers perform the same setup checks and start the app.

### Stop Holo

Return to the terminal running Holo and press **Ctrl+C**.

## 🔍 Health checks

Use these URLs to check the local services:

| Endpoint | Expected result |
|---|---|
| <code>http://localhost:8000/api/health</code> | Holo server health (<code>ok: true</code>). |
| <code>http://localhost:8000/api/status</code> | Holo service and controller route information. |
| <code>http://localhost:8000/api/models</code> | Installed Ollama models and the default selection. |
| <code>http://localhost:8000/api/conversation</code> | Current shared conversation and selected model. |

To verify Ollama directly:

~~~bash
ollama list
curl http://127.0.0.1:11434/api/tags
~~~

## 🧰 Development and tests

Install dependencies:

~~~bash
npm install
~~~

Run the syntax checks:

~~~bash
npm run check
~~~

Run the server and mock-Ollama smoke tests:

~~~bash
npm test
~~~

The smoke tests cover the main page, <code>/c</code> route, local Three.js asset, model discovery, streamed replies, shared-session events, and cancellation of an upstream generation.

## 🗂 Project structure

~~~text
hollogram-local-ai/
├── .github/
│   └── workflows/
│       └── ci.yml           # Windows and Linux CI checks
├── scripts/
│   ├── check.js             # Server and browser JavaScript syntax checks
│   └── smoke.js             # Mock Ollama integration tests
├── static/
│   ├── app.js               # Main chat, speech output, and wireframe avatar
│   ├── control.html         # Separate /c voice console page
│   ├── control.css          # Voice console styling
│   ├── control.js           # Microphone selection, Bluetooth input test and voice chat
│   ├── microphone-core.js   # Browser support checks and exact input constraints
│   ├── index.html           # Main Holo interface
│   └── style.css            # Main black neon interface
├── .env.example             # Example local configuration
├── .gitignore
├── LICENSE
├── package.json
├── server.js                # HTTP server, Ollama proxy, SSE and shared session
├── start-linux.sh
├── start-windows.bat
└── start-windows.ps1
~~~

## 🔐 Privacy and remote-access security

Holo is local-first, but a few browser and network details matter:

- Chat prompts are sent to the Ollama URL in <code>.env</code>. When Ollama runs locally, model inference stays on that machine.
- Browser speech recognition is provided by the browser/platform and may use an online recognition service. Holo sends the resulting text to Ollama; it does not send raw microphone audio to the Ollama chat endpoint.
- Browser speech synthesis uses voices installed or exposed by the browser/operating system.
- Holo has **no built-in authentication**. Anyone who can reach the Holo web server can use it and submit prompts to the configured Ollama endpoint.
- Keep port <code>8000</code> private unless you intentionally share access. For remote use, protect the application with Cloudflare Access, a VPN, or another access-control layer.
- Never expose Ollama's port <code>11434</code> directly to the public internet.

## 🛠 Troubleshooting

<details>
<summary><strong>Holo cannot connect to Ollama</strong></summary>

Make sure Ollama is running and check:

~~~bash
ollama list
curl http://127.0.0.1:11434/api/tags
~~~

For a different computer, verify the private IP, firewall rule, and <code>OLLAMA_HOST</code> configuration on the Ollama machine.
</details>

<details>
<summary><strong>No models are detected</strong></summary>

Download a chat-capable model:

~~~bash
ollama pull qwen3:4b
ollama list
~~~

Reload Holo. If you set <code>OLLAMA_MODEL</code>, make sure it exactly matches a model name shown by <code>ollama list</code>.
</details>

<details>
<summary><strong>The microphone does not start on <code>/c</code></strong></summary>

- Use a current Chrome or Edge browser and allow microphone access for the Holo website.
- Use <code>http://localhost:8000/c</code> on the same computer or the HTTPS <code>/c</code> tunnel URL for remote access.
- Pair the Bluetooth headset in your operating system first, then press **ENABLE / REFRESH DEVICES** on <code>/c</code>.
- Choose the headset's microphone (not only its headphone/speaker output) and press **TEST MIC**. Speak and check whether the input meter moves.
- If the browser says it cannot use the selected microphone for recognition, set that headset as the system default input and choose **System default microphone** in Holo.
- Check operating-system microphone privacy settings and reconnect the headset if it disappears.
- Browser speech recognition may require an internet connection even when Ollama runs locally.
</details>

<details>
<summary><strong>The avatar is blank or WebGL is unavailable</strong></summary>

Holo now falls back to a built-in 2D wireframe avatar if Three.js or WebGL cannot initialize. The chat and voice interface should still start. Update your browser and graphics drivers and enable hardware acceleration to restore the full 3D avatar.
</details>

<details>
<summary><strong>Port 8000 is already in use</strong></summary>

Change <code>PORT</code> in <code>.env</code>, for example:

~~~env
PORT=8010
~~~

Then open <code>http://localhost:8010</code> and <code>http://localhost:8010/c</code>.
</details>

## 📄 License

Holo is released under the [MIT License](LICENSE).

---

<div align="center">

**Made for people who want their own local AI companion.**

[Repository](https://github.com/60error404-cmd/hollogram-local-ai) · [Issues](https://github.com/60error404-cmd/hollogram-local-ai/issues) · [Ollama](https://ollama.com/)

<a href="https://nowpayments.io/donation?api_key=b9dd6aa0-47e5-4831-8e27-545f1decf8fa" target="_blank" rel="noreferrer noopener">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="https://nowpayments.io/images/embeds/donation-button-white.svg">
    <img src="https://nowpayments.io/images/embeds/donation-button-black.svg" alt="Support Holo with cryptocurrency" width="190">
  </picture>
</a>

</div>
