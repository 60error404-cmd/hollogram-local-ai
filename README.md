# Holo — Local Ollama AI Assistant

Holo is a local-first voice assistant with an animated 3D human avatar, facial-expression states, browser voice input and spoken replies, a four-sided phone-hologram layout, and mobile fullscreen support. Ollama provides the AI backend.

Holo uses Node.js and npm and supports **Windows 10/11 and Linux** (desktop, workstation, or VPS). It has no Python runtime requirement.

## Features

- Connects to a local or privately reachable Ollama API
- Automatically detects installed Ollama models
- Optional model override in `.env`; no model picker is required in the UI
- Configurable Ollama API URL
- Browser speech recognition and speech synthesis
- Animated Three.js human avatar with basic facial-expression states
- Four-sided hologram layout for a clear phone pyramid
- Responsive layout and fullscreen mode
- Password-protected web interface
- Streamed Ollama replies with no Holo-imposed model response timeout

## Requirements

- Node.js 20 or newer (npm is included with the standard Node.js installer)
- Ollama running locally or reachable from the computer running Holo
- A modern browser
- Optional: Cloudflare Tunnel for remote phone access

## Windows 10/11

1. Install Node.js 20 or newer from [nodejs.org](https://nodejs.org/). Keep the npm option enabled in the installer.
2. Install and start [Ollama for Windows](https://ollama.com/download/windows), or configure Holo to reach another Ollama host.
3. Open PowerShell or Command Prompt.
4. Clone the repository and enter the folder:

   ```powershell
   git clone https://github.com/60error404-cmd/hollogram-local-ai.git
   cd hollogram-local-ai
   ```

5. Create the environment file:

   ```powershell
   Copy-Item .env.example .env
   notepad .env
   ```

6. Set `APP_PASSWORD` and `SESSION_SECRET` in `.env`. A secret can be generated with:

   ```powershell
   node -p "require('node:crypto').randomBytes(32).toString('hex')"
   ```

7. Install dependencies and start Holo:

   ```powershell
   npm install
   npm start
   ```

8. Open [http://localhost:8000](http://localhost:8000) and enter the `APP_PASSWORD` value from `.env`.

### Windows one-click launchers

You can use either launcher from the project folder:

- **Command Prompt:** double-click `start-windows.bat`, or run it from CMD.
- **PowerShell:** run `./start-windows.ps1`. If PowerShell blocks local scripts, run `powershell -ExecutionPolicy Bypass -File .\start-windows.ps1`.

The launchers check the Node.js version, create `.env` from the example when needed, run `npm install`, and start Holo. Edit `.env` before exposing Holo through a tunnel.

## Linux desktop or workstation

Install Node.js 20+ and Ollama using their official installation instructions. Then run:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
bash start-linux.sh
```

The Linux launcher checks the Node.js version, creates the environment file if missing, installs npm dependencies, and starts Holo.

You can also run the commands manually:

```bash
npm install
npm start
```

Open [http://localhost:8000](http://localhost:8000).

## Linux VPS deployment

1. Install Node.js 20+ and npm.
2. Install Ollama on the VPS, or connect to an Ollama host through a trusted private network/VPN.
3. Clone this repository.
4. Create and edit `.env`.
5. Run `npm install` and `npm start`.
6. Use a reverse proxy or Cloudflare Tunnel for HTTPS access.

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
npm install
npm start
```

For a persistent service, use systemd or a process manager such as PM2. Keep the web app behind HTTPS and access controls. If Ollama runs on a different machine, make sure the VPS can reach that machine over a private network.

## Ollama URL and model configuration

Edit the `.env` file:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
```

- `OLLAMA_BASE_URL`: Ollama API base URL. By default, it points to Ollama on the same computer as Holo.
- `OLLAMA_MODEL`: optional exact model name. Leave it blank for automatic discovery of installed models.

Holo queries Ollama's `/api/tags` endpoint and uses the first installed model by default. The exact model selected is displayed in the interface. If an explicit `OLLAMA_MODEL` value is provided, Holo uses that model instead. The model must exist on the Ollama server and support chat/completion; embedding-only models cannot respond to chat.

Holo is not tied to a specific model brand or family. It uses the model names and chat API exposed by the configured Ollama server.

### Example: Ollama on another computer

```env
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_MODEL=
```

Use an address reachable from the computer or VPS running Holo. Do not publish Ollama's port 11434 directly to the public internet. Use a VPN or trusted private network between Holo and Ollama.

## Cloudflare Tunnel — Windows and Linux

Keep Holo running, open a second terminal on the same computer, and run:

```bash
cloudflared tunnel --url http://localhost:8000
```

The command is the same in PowerShell, Command Prompt, and Linux terminals once `cloudflared` is installed. Open the HTTPS URL printed by Cloudflare on your phone, unlock Holo, allow microphone access, select **HOLOGRAM**, and use the fullscreen control.

Quick Tunnel addresses are temporary. Use a named Cloudflare Tunnel for a stable hostname. Set a strong `APP_PASSWORD` and consider Cloudflare Access before exposing the web app publicly.

## Long-running Ollama responses

Holo does not set an application-level timeout for Ollama model discovery or chat generation. The Ollama HTTP client has its connection, response-header, and response-body timeouts disabled.

Chat output is streamed into the interface as Ollama generates it. While a model is loading or thinking before its first token, Holo sends periodic keep-alive events to keep the browser connection active. There is no fixed Holo response-duration limit.

A browser, operating system, network, reverse proxy, hosting provider, or tunnel can still close a connection independently of Holo. Those external limits cannot be disabled by an application setting.

## Voice commands

Examples:

- "Hologram mode" or "3D mode"
- "Full screen" or "Exit fullscreen"
- "Clear chat"
- "Mute voice" or "Enable voice"
- "Stop talking"

Speech-recognition support depends on the browser and operating system. Text chat remains available if voice input is not supported.

## Configuration

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `0.0.0.0` | Address the Holo web server binds to |
| `PORT` | `8000` | Holo web server port |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama API base URL |
| `OLLAMA_MODEL` | blank | Optional model override; blank enables automatic discovery |
| `APP_PASSWORD` | generated for the current run | Password used to unlock the interface |
| `SESSION_SECRET` | generated for the current run | Secret used to sign session cookies |

Set `APP_PASSWORD` and `SESSION_SECRET` before exposing Holo beyond localhost. If either is blank, a temporary value is generated and printed at startup. Temporary values change after a restart.

## Development and tests

```bash
npm install
npm run check
npm test
```

These npm commands also work in Windows PowerShell and Command Prompt.

## Privacy and security

- Chat requests are sent from Holo's server to the Ollama endpoint configured in `.env`.
- Keep Ollama on localhost or a trusted private network. Do not expose port 11434 directly.
- Use a strong app password and session secret.
- Use HTTPS and access controls for internet-facing deployments.
- Browser speech recognition and speech synthesis depend on browser/platform support and their privacy behavior.

## License

Released under the MIT License. See [LICENSE](./LICENSE).
