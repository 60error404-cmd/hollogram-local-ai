# Holo — Local Ollama AI Assistant

Holo is a local-first voice assistant with an animated 3D human avatar, conversational facial expressions, voice input and spoken replies, a four-sided phone-hologram layout, and a mobile fullscreen view. The AI backend is Ollama.

The app uses a lightweight Node.js server and installs Three.js through npm. It can run on a Linux workstation or a Linux VPS.

## Features

- Ollama integration using the Ollama HTTP API
- Automatic discovery of installed Ollama models
- Optional model-name override through `.env`
- Configurable Ollama API URL through `.env`
- Browser voice recognition and speech synthesis
- Animated Three.js human avatar with basic facial-expression states
- Four-sided hologram presentation for a clear phone pyramid
- Responsive layout and fullscreen mode
- Password-protected web interface

## Requirements

- Node.js 20 or newer (includes npm)
- Ollama running locally or reachable at the configured API URL
- A modern browser
- Optional: Cloudflare Tunnel for secure remote browser access

## Run locally on Linux

Clone the repository and install the npm project:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
npm install
cp .env.example .env
```

Edit `.env` and set an app password and a strong session secret. A session secret can be generated with:

```bash
openssl rand -hex 32
```

Start Holo:

```bash
npm start
```

Open [http://localhost:8000](http://localhost:8000) and enter the `APP_PASSWORD` value from `.env`.

For development with automatic Node.js restarts:

```bash
npm run dev
```

Run the built-in syntax check:

```bash
npm run check
```

## Run on another Linux PC

Use the same commands above on the target computer. Install and start Ollama on that computer, or configure `OLLAMA_BASE_URL` to point to an Ollama endpoint that the app server can reach over a trusted private network.

By default, Holo listens on `0.0.0.0:8000`, so it can be reached from other devices on the same LAN using the host computer's LAN IP address. Only do this on a trusted network and keep the app password enabled.

## Deploy on a Linux VPS

1. Install Node.js 20 or newer and npm.
2. Install Ollama on the VPS, or make a private network connection to an Ollama host.
3. Clone the repository and enter its directory.
4. Run `npm install`.
5. Create `.env` from `.env.example` and configure the Ollama URL, optional model name, app password, and session secret.
6. Run `npm start`.
7. Put a reverse proxy or Cloudflare Tunnel in front of the app when remote HTTPS access is required.

Example:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
npm install
cp .env.example .env
nano .env
npm start
```

For a long-running VPS service, use a process manager such as systemd or PM2. Keep the app bound to a private interface or protect it behind HTTPS and access controls.

## Ollama URL and model configuration

Edit `.env`:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
OLLAMA_TIMEOUT=180
```

- `OLLAMA_BASE_URL` is the base URL of the Ollama API. The default is the Ollama service on the same computer.
- `OLLAMA_MODEL` is optional. Leave it empty to let Holo discover installed models from Ollama and automatically use the first model returned by the Ollama model list.
- To always use a particular installed model, set `OLLAMA_MODEL` to its exact name, including its tag when present, such as `llama3.2:latest`.
- `OLLAMA_TIMEOUT` is the maximum response wait time in seconds.

Holo uses Ollama's `/api/tags` endpoint to discover installed models and `/api/chat` to send messages. It has no hard-coded model family and works with chat-capable models supported by the configured Ollama server. The selected model must be installed on that server.

If more than one model is installed and `OLLAMA_MODEL` is blank, Holo automatically uses the first chat model listed by Ollama. To choose another model without adding a selector to the interface, set its exact name in `.env` and restart Holo.

### Example: Ollama on another host

```env
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_MODEL=
```

Use an address that is reachable from the computer or VPS running Holo. Do not expose Ollama's port directly to the public internet. Use a VPN or trusted private network between Holo and the Ollama host.

## Cloudflare Tunnel

With Holo running locally, open another terminal on the same host:

```bash
cloudflared tunnel --url http://localhost:8000
```

Open the HTTPS URL printed by Cloudflare on your phone. Unlock Holo, grant microphone permission, select **HOLOGRAM**, and use the fullscreen control.

Quick Tunnel addresses are temporary. For a stable address, configure a named Cloudflare Tunnel. Use a strong `APP_PASSWORD` and consider Cloudflare Access when exposing the app to the internet.

## Voice commands

Examples:

- "Hologram mode" or "3D mode"
- "Full screen" or "Exit fullscreen"
- "Clear chat"
- "Mute voice" or "Enable voice"
- "Stop talking"

Speech recognition availability depends on the browser. Text chat remains available if voice input is unsupported.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `0.0.0.0` | Address the Holo web server binds to |
| `PORT` | `8000` | Holo web server port |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama API base URL |
| `OLLAMA_MODEL` | blank | Optional model override; blank enables automatic discovery |
| `OLLAMA_TIMEOUT` | `180` | Chat timeout in seconds |
| `APP_PASSWORD` | generated for the current run | Password used to unlock the web interface |
| `SESSION_SECRET` | generated for the current run | Secret used to sign session cookies |

Set `APP_PASSWORD` and `SESSION_SECRET` before exposing Holo beyond localhost. If they are left blank, temporary values are generated and printed by the server at startup; temporary values change after a restart.

## Privacy and security

- Chat requests are sent from the Holo server to the Ollama URL configured in `.env`.
- Keep Ollama on localhost or a trusted private network. Do not publish port 11434 directly.
- Use a strong app password and session secret.
- Use HTTPS and access controls for internet-facing deployments.
- Browser speech recognition and speech synthesis depend on browser/platform support and their own privacy behavior.

## License

Holo is released under the MIT License. See [LICENSE](./LICENSE).
