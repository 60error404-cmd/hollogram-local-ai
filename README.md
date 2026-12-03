# Holo — Local Ollama Hologram Assistant

Holo is a local-first voice assistant powered by an Ollama model running on your own computer. It includes an animated 3D human avatar, basic facial-expression states, browser voice input/output, a four-sided phone-hologram view, and a mobile fullscreen control.

## Requirements

- Python 3.10+
- [Ollama](https://ollama.com/) installed and running on the same computer
- A modern browser; Chrome on Android is recommended for microphone recognition
- [cloudflared](https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/) only when opening the app remotely on your phone

## Quick start — Linux/macOS

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
```

Edit `.env` and set a private `APP_PASSWORD` and long random `SESSION_SECRET`. Then run:

```bash
bash run.sh
```

Open http://localhost:8000 and unlock Holo using the password in `.env`.

## Quick start — Windows

Clone the repository, open the project folder, copy `.env.example` to `.env`, set `APP_PASSWORD` and `SESSION_SECRET`, and run:

```bat
run.bat
```

## Open Holo on your phone with Cloudflare Tunnel

Keep Holo running on your computer. Open a second terminal on that same computer and run:

```bash
cloudflared tunnel --url http://localhost:8000
```

Open the HTTPS `trycloudflare.com` URL printed by cloudflared on your phone. Unlock Holo, allow microphone access, select **HOLOGRAM**, tap the fullscreen control, and place your clear four-sided reflector pyramid over the centre of the phone display.

A Quick Tunnel URL is temporary and changes when the tunnel is restarted. For a stable hostname, configure a named Cloudflare Tunnel and consider Cloudflare Access.

## Ollama model

Holo lists the models already installed in Ollama. To install a small example model:

```bash
ollama pull qwen2.5:3b
```

Choose it from the model selector in the Holo header.

## Voice commands

The browser speech-recognition layer supports commands such as:

- "Hologram mode" / "3D mode"
- "Full screen" / "Exit fullscreen"
- "Clear chat"
- "Mute voice" / "Enable voice"
- "Stop talking"

You can also speak a normal question to send it to Ollama. Text chat remains available when speech recognition is unsupported.

## Configuration

`.env.example` documents the available settings:

- `OLLAMA_BASE_URL`: Ollama API address; default is `http://127.0.0.1:11434`.
- `OLLAMA_TIMEOUT`: request timeout in seconds; default is `180`.
- `APP_PASSWORD`: password required to unlock Holo. Set this before exposing the app through a tunnel.
- `SESSION_SECRET`: random secret used to sign the browser session cookie. Set a long random value.

Never expose Ollama's port 11434 directly to the public internet. Keep the app password private. A Cloudflare Tunnel makes the web app reachable, so use a strong password and Cloudflare Access for an internet-facing setup.

## How it works

- FastAPI serves the app and proxies authenticated chat requests to your local Ollama API.
- Three.js renders the stylized procedural human avatar with blinking, mouth movement, head movement, and simple expression states.
- Browser SpeechRecognition handles voice input where supported; SpeechSynthesis speaks the replies.
- Hologram mode lays out four rotated avatar views for a clear four-sided phone pyramid.

The avatar is procedural 3D artwork, not a photorealistic human scan. The physical transparent pyramid is not included.

## Troubleshooting

- **Ollama unavailable:** Start Ollama and confirm `ollama list` works on the computer running Holo.
- **No models shown:** Run `ollama pull qwen2.5:3b`, then refresh Holo.
- **Microphone unavailable:** Use HTTPS through Cloudflare or localhost, allow microphone permission, and try Chrome on Android.
- **Tunnel does not load:** Keep both Holo and cloudflared running; open the exact HTTPS URL printed by cloudflared.
- **Slow replies:** Try a smaller local model or increase `OLLAMA_TIMEOUT`.

## Privacy

Prompts are sent from this web app to the Ollama endpoint configured on the host computer. Speech recognition and speech synthesis are provided by the browser and may depend on browser/platform services. Do not put secrets or sensitive information into the assistant unless you understand the privacy behavior of your chosen model and browser.
