# Holo — Local Ollama AI Assistant

Holo is a local-first voice assistant with an animated 3D human avatar, facial-expression states, browser voice input and spoken replies, a four-sided phone-hologram layout, and mobile fullscreen support. Ollama provides the AI backend.

Holo uses Node.js and npm and supports **Windows 10/11 and Linux** (desktop, workstation, or VPS). It has no Python runtime requirement and no built-in login or password screen.

## Features

- Connects to a local or privately reachable Ollama API
- Automatically detects installed Ollama models
- Optional model override in `.env`; no model picker is required in the UI
- Configurable Ollama API URL
- Browser speech recognition and speech synthesis
- Animated Three.js human avatar with basic facial-expression states
- Four-sided hologram layout for a clear phone pyramid
- Responsive layout and fullscreen mode
- Opens directly without an app password or login

## Requirements

- Node.js 20 or newer (npm is included with the standard Node.js installer)
- Ollama running locally or reachable from the computer running Holo
- A modern browser
- Optional: Cloudflare Tunnel for remote phone access

## Windows 10/11

1. Install Node.js 20 or newer from [nodejs.org](https://nodejs.org/).
2. Install and start [Ollama for Windows](https://ollama.com/download/windows), or configure Holo to reach another Ollama host.
3. Open PowerShell or Command Prompt and clone the repository:

   ```powershell
   git clone https://github.com/60error404-cmd/hollogram-local-ai.git
   cd hollogram-local-ai
   ```

4. Create the environment file:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

5. Set `OLLAMA_BASE_URL` or `OLLAMA_MODEL` only when needed, then install and start:

   ```powershell
   npm install
   npm start
   ```

6. Open [http://localhost:8000](http://localhost:8000). Holo opens directly.

### Windows launchers

- **Command Prompt:** double-click `start-windows.bat` or run it from CMD.
- **PowerShell:** run `./start-windows.ps1`. If scripts are blocked, run `powershell -ExecutionPolicy Bypass -File .\start-windows.ps1`.

The launchers check Node.js, create `.env` when missing, install npm dependencies, and start Holo.

## Linux desktop or workstation

Install Node.js 20+ and Ollama using their official installation instructions. Then run:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
bash start-linux.sh
```

Or start manually:

```bash
npm install
npm start
```

Open [http://localhost:8000](http://localhost:8000).

## Linux VPS deployment

1. Install Node.js 20+ and npm.
2. Install Ollama on the VPS, or connect to an Ollama host through a trusted private network/VPN.
3. Clone the repository.
4. Create and edit `.env`.
5. Run `npm install` and `npm start`.
6. Use a reverse proxy or Cloudflare Tunnel if HTTPS remote access is required.

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
npm install
npm start
```

For a persistent service, use systemd or a process manager such as PM2.

## Ollama URL and model configuration

Edit `.env`:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
```

- `OLLAMA_BASE_URL`: Ollama API base URL. By default, it points to Ollama on the same computer as Holo.
- `OLLAMA_MODEL`: optional exact model name. Leave it blank for automatic discovery of installed models.

Holo queries Ollama's `/api/tags` endpoint and uses the first installed model by default. The exact model selected is displayed in the interface. If an explicit `OLLAMA_MODEL` value is provided, Holo uses that model instead. The model must exist on the Ollama server and support chat; embedding-only models cannot respond to chat.

### Example: Ollama on another computer

```env
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_MODEL=
```

Use an address reachable from the computer or VPS running Holo. Do not expose Ollama's port 11434 directly to the public internet. Use a VPN or trusted private network between Holo and Ollama.

## Cloudflare Tunnel — Windows and Linux

Keep Holo running, open a second terminal on the same computer, and run:

```bash
cloudflared tunnel --url http://localhost:8000
```

Open the HTTPS URL printed by Cloudflare on your phone, allow microphone access, select **HOLOGRAM**, and use the fullscreen control.

Quick Tunnel addresses are temporary. Use a named Cloudflare Tunnel for a stable hostname.

## Access and security

Holo has **no built-in authentication**. Anyone who can reach the Holo web address can use the assistant and send prompts to the configured Ollama server. Keep the Holo port private unless public access is intended. For remote access, use Cloudflare Access, a VPN, or another external access-control layer. Do not expose Ollama's port 11434 directly to the public internet.

## Long-running Ollama responses

Holo does not set an application-level timeout for Ollama model discovery or chat generation. The Ollama HTTP client has its connection, response-header, and response-body timeouts disabled.

Chat output is streamed into the interface as Ollama generates it. While a model is loading or thinking before its first token, Holo sends periodic keep-alive events to keep the browser connection active. There is no fixed Holo response-duration limit.

A browser, operating system, network, reverse proxy, hosting provider, or tunnel can still close a connection independently of Holo.

## Voice commands

Examples:

- "Hologram mode" or "3D mode"
- "Full screen" or "Exit fullscreen"
- "Clear chat"
- "Mute voice" or "Enable voice"
- "Stop talking"

Speech-recognition support depends on the browser and operating system. Text chat remains available if voice input is unsupported.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `0.0.0.0` | Address the Holo web server binds to |
| `PORT` | `8000` | Holo web server port |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama API base URL |
| `OLLAMA_MODEL` | blank | Optional model override; blank enables automatic discovery |

## Development and tests

```bash
npm install
npm run check
npm test
```

These commands also work in Windows PowerShell and Command Prompt.

## Privacy

Chat requests are sent from Holo's server to the Ollama endpoint configured in `.env`. Browser speech recognition and speech synthesis depend on browser/platform support and their privacy behavior.

## License

Released under the MIT License. See [LICENSE](./LICENSE).
