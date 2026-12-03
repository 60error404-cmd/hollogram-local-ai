# Holo — Local Ollama AI Assistant

Holo is a local-first voice assistant with an animated 3D human avatar, facial-expression states, browser voice input and spoken replies, a four-sided phone-hologram layout, and mobile fullscreen support. Ollama provides the AI backend.

Holo uses Node.js and npm. It supports **Windows 10/11 and Linux**, including desktop computers, workstations, and VPS hosts. Python is not required. Holo has no built-in login or password screen.

## Contents

- [What you need](#what-you-need)
- [1. Install Ollama](#1-install-ollama)
- [2. Download an Ollama model](#2-download-an-ollama-model)
- [3. Install Node.js](#3-install-nodejs)
- [4. Download and install Holo](#4-download-and-install-holo)
- [5. Configure the .env file](#5-configure-the-env-file)
- [6. Start Holo](#6-start-holo)
- [7. Check that everything works](#7-check-that-everything-works)
- [Windows quick setup](#windows-quick-setup)
- [Linux quick setup](#linux-quick-setup)
- [VPS setup](#vps-setup)
- [Use Ollama on a different computer](#use-ollama-on-a-different-computer)
- [Open Holo on a phone](#open-holo-on-a-phone)
- [Troubleshooting](#troubleshooting)
- [Configuration reference](#configuration-reference)
- [Features and notes](#features-and-notes)
- [License](#license)

## What you need

1. **Node.js 20 or newer** (npm is included with Node.js).
2. **Ollama** installed on the computer that will run the AI model, or on another computer reachable over a trusted private network.
3. At least one Ollama **chat/generation model** downloaded.
4. A modern browser such as a current version of Chrome, Edge, or Firefox.

Model size and speed depend on your computer's available RAM, GPU, and storage. A smaller model is usually easier to run on a normal laptop or a CPU-only VPS. Large models can be slow or fail to load on machines without enough memory.

## 1. Install Ollama

Ollama is the program that downloads and runs the AI model. Holo connects to Ollama's local API; it does not bundle an AI model.

Official download page: <https://ollama.com/download>

### Windows 10/11

1. Open <https://ollama.com/download/windows>.
2. Download and run the Windows installer.
3. Finish the installation and launch Ollama from the Start menu if it does not start automatically.
4. Open PowerShell or Command Prompt and check the installation:

   ```powershell
   ollama --version
   ```

You can also install Ollama from PowerShell using its official installer command:

```powershell
irm https://ollama.com/install.ps1 | iex
```

### Linux

On most supported Linux distributions, open a terminal and run the official installer:

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

Check the installation:

```bash
ollama --version
```

On a Linux machine with systemd, the installer normally configures Ollama as a service. Check it with:

```bash
sudo systemctl status ollama
```

If Ollama is not running, start it:

```bash
sudo systemctl start ollama
```

If your Linux environment does not use systemd (some containers and VPS environments do not), start Ollama manually in its own terminal:

```bash
ollama serve
```

Keep that terminal/process running while you use Holo. If the command says the address is already in use, Ollama may already be running; test it with `ollama list` in another terminal.

Official Linux instructions: <https://docs.ollama.com/linux>

## 2. Download an Ollama model

You can use **any model available in Ollama that supports chat/text generation**. Holo does not require a specific model family or provider. The model must be installed on the Ollama server that Holo connects to.

Browse available models and their sizes here:

- Ollama model library: <https://ollama.com/library>
- Qwen3 model options: <https://ollama.com/library/qwen3>
- Gemma 4 model options: <https://ollama.com/library/gemma4>

### Example: download a model

For example, to download Qwen3 4B:

```bash
ollama pull qwen3:4b
```

Or download the 8B version:

```bash
ollama pull qwen3:8b
```

You can use another model instead. Replace the name with the exact model/tag from the Ollama library:

```bash
ollama pull MODEL_NAME
```

### Test the model before using Holo

Run the model once to confirm that it works:

```bash
ollama run qwen3:4b
```

Type a message at the prompt. When it responds, type `/bye` to exit.

### See which models are installed

```bash
ollama list
```

Example output:

```text
NAME        ID       SIZE
qwen3:4b    ...      ...
```

Use the full name in the `NAME` column when setting `OLLAMA_MODEL`.

**Important:** A model that only creates embeddings is not a chat model and cannot answer Holo conversations. Choose a text/chat generation model. Holo sends text conversations to Ollama; the browser handles voice input and spoken output.

## 3. Install Node.js

Holo requires Node.js **20 or newer**. npm comes with the normal Node.js installer.

1. Open <https://nodejs.org/en/download>.
2. Download an LTS release that is version 20 or newer for your operating system.
3. Install it using the normal installer.
4. Close and reopen your terminal, then verify:

```bash
node --version
npm --version
```

The Node.js version must be `v20.0.0` or higher. If the command is not found, restart the terminal or reinstall Node.js and ensure it is added to PATH.

## 4. Download and install Holo

Open a terminal in the folder where you want Holo installed.

Clone the repository:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
```

Install the app dependencies:

```bash
npm install
```

This installs the dependencies specified by the project, including Three.js. You do not need Python, a Python virtual environment, or a separate Three.js download.

## 5. Configure the .env file

Holo reads its settings from a file named `.env` in the project root.

Create it from the example file.

### Windows PowerShell

```powershell
Copy-Item .env.example .env
notepad .env
```

### Linux

```bash
cp .env.example .env
nano .env
```

### Recommended configuration: Ollama and Holo on the same computer

Put these values in `.env`:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=
HOST=0.0.0.0
PORT=8000
```

What each setting means:

| Variable | Value | Meaning |
|---|---|---|
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama API address when Ollama is running on the same computer |
| `OLLAMA_MODEL` | blank | Automatically use the first installed model Ollama reports |
| `HOST` | `0.0.0.0` | Let Holo listen on the computer's network interfaces |
| `PORT` | `8000` | Holo web app port |

### Choose a specific model instead of automatic selection

If you installed more than one model, it is better to set the model you want Holo to use.

For example, if `ollama list` displays `qwen3:4b`, set:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

Replace `qwen3:4b` with the exact name shown by `ollama list`. Do not include quotation marks. Save the file and restart Holo after changing it.

### Automatic model selection

To let Holo choose automatically, keep this line empty:

```env
OLLAMA_MODEL=
```

Holo checks Ollama's `/api/tags` endpoint and selects the first installed model returned by Ollama. The selected model is shown in the interface. The order is determined by Ollama, so use an explicit `OLLAMA_MODEL` value when you need a particular model.

### If Ollama is on another computer

For example, if Ollama is running on a different computer at private-network address `192.168.1.50`, the Holo computer would use:

```env
OLLAMA_BASE_URL=http://192.168.1.50:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

The other computer must be configured to accept connections from the Holo computer. See [Use Ollama on a different computer](#use-ollama-on-a-different-computer) below. Do not expose port `11434` directly to the public internet.

The `.env` file is ignored by Git. Keep your own settings in it; do not commit it to the repository.

## 6. Start Holo

Run this command from the Holo project folder:

```bash
npm start
```

You should see a message similar to:

```text
Holo is running at http://localhost:8000
Ollama endpoint: http://127.0.0.1:11434
Model mode: automatic (first installed Ollama model)
```

Open this address in your browser:

<http://localhost:8000>

Holo opens directly. There is no Holo password or login to configure.

### Optional startup scripts

The repository includes launchers:

- **Windows:** double-click `start-windows.bat`, or run `./start-windows.ps1` in PowerShell.
- **Linux:** run `bash start-linux.sh`.

The launchers check for Node.js, create `.env` from `.env.example` if it is missing, install npm dependencies, and start Holo. You still need Ollama running and at least one chat model downloaded.

To stop Holo when running in the terminal, press `Ctrl+C`.

## 7. Check that everything works

Check Ollama first:

```bash
ollama list
```

Check that Ollama's local API responds:

### Linux

```bash
curl http://127.0.0.1:11434/api/tags
```

### Windows PowerShell

```powershell
Invoke-RestMethod http://127.0.0.1:11434/api/tags
```

Then check Holo's model detection:

- Open <http://localhost:8000/api/health> — it should return an `ok: true` response.
- Open <http://localhost:8000/api/models> — it should list the installed models and the model Holo selected.
- Open <http://localhost:8000> and send a chat message.

If `/api/models` shows no models, pull a chat model using `ollama pull MODEL_NAME`, then reload the page.

## Windows quick setup

This is the complete command sequence after installing Ollama and Node.js:

1. Install Ollama from <https://ollama.com/download/windows>.
2. Install Node.js 20+ from <https://nodejs.org/en/download>.
3. Open PowerShell:

```powershell
ollama pull qwen3:4b
ollama run qwen3:4b
```

Send a test message, then enter `/bye`.

4. Download Holo and configure it:

```powershell
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
Copy-Item .env.example .env
notepad .env
```

5. In `.env`, use these values (or leave `OLLAMA_MODEL` blank for automatic selection):

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

6. Save `.env`, then install and run Holo:

```powershell
npm install
npm start
```

7. Visit <http://localhost:8000>.

You can alternatively double-click `start-windows.bat` after creating `.env`.

## Linux quick setup

On Ubuntu, Debian, and most supported Linux distributions:

1. Install Ollama:

```bash
curl -fsSL https://ollama.com/install.sh | sh
```

2. Download and test a model:

```bash
ollama pull qwen3:4b
ollama run qwen3:4b
```

Type a test message and enter `/bye`.

3. Install Node.js 20+ from <https://nodejs.org/en/download> (or your distribution's supported Node.js package source). Check with `node --version` and `npm --version`.

4. Download and start Holo:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
npm install
npm start
```

5. In `.env`, set:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

6. Visit <http://localhost:8000>.

If Ollama is not running as a service in your Linux environment, start `ollama serve` in another terminal and keep it running.

## VPS setup

Holo can run on a Linux VPS. Ollama can run on the same VPS or on a separate computer with a private connection to it.

**Important:** Running an AI model on a VPS needs enough RAM, storage, and CPU/GPU resources. A small CPU-only VPS may respond very slowly or may not have enough memory to load the model. Check the model's download size and system requirements before choosing it.

### Option A: Ollama and Holo on the same VPS

1. Connect to your VPS with SSH.
2. Install Ollama and Node.js 20+.
3. Download a model that fits the VPS:

```bash
ollama pull qwen3:4b
```

4. Confirm Ollama is running:

```bash
ollama list
curl http://127.0.0.1:11434/api/tags
```

5. Clone and configure Holo:

```bash
git clone https://github.com/60error404-cmd/hollogram-local-ai.git
cd hollogram-local-ai
cp .env.example .env
nano .env
```

6. Set the local Ollama endpoint and the exact model name:

```env
OLLAMA_BASE_URL=http://127.0.0.1:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

7. Install and start Holo:

```bash
npm install
npm start
```

8. Keep the app running and put HTTPS access in front of it using Cloudflare Tunnel or a reverse proxy.

### Keep Holo running after you disconnect from SSH

For a simple temporary background launch:

```bash
nohup npm start > holo.log 2>&1 &
```

See output with:

```bash
tail -f holo.log
```

For a production VPS, use a service manager (for example, systemd or PM2) so Holo can restart after a crash or server reboot. Example using PM2:

```bash
sudo npm install -g pm2
pm2 start server.js --name holo
pm2 save
pm2 startup
```

PM2 prints a command after `pm2 startup`; run the printed command to enable startup on boot. Keep Ollama running as well.

### Option B: Ollama on your own computer, Holo on the VPS

This can be useful when your VPS is not powerful enough to run the model. Set up Ollama on your own computer and connect the VPS to it over a trusted VPN/private network. The VPS must be able to reach the Ollama API address.

For example, if the private VPN address of your Ollama computer is `100.64.0.10`, use:

```env
OLLAMA_BASE_URL=http://100.64.0.10:11434
OLLAMA_MODEL=qwen3:4b
HOST=0.0.0.0
PORT=8000
```

Do not use a public, unprotected Ollama endpoint. If the computer running Ollama is turned off or disconnected, Holo will not be able to generate replies.

## Use Ollama on a different computer

By default, Ollama listens on `127.0.0.1:11434`, which allows local connections only. To let Holo on another machine connect, configure Ollama to listen on a private network interface and restrict access with your firewall/VPN.

For Linux with the systemd Ollama service:

1. Run:

```bash
sudo systemctl edit ollama.service
```

2. Add:

```ini
[Service]
Environment="OLLAMA_HOST=0.0.0.0:11434"
```

3. Save, then run:

```bash
sudo systemctl daemon-reload
sudo systemctl restart ollama
```

4. Allow port `11434` only from the trusted private network or the Holo host. Do not open it to everyone on the internet.

On Windows, Ollama inherits environment variables when it starts. Configure the `OLLAMA_HOST` user/system environment variable as `0.0.0.0:11434`, fully quit Ollama, and reopen it. Restrict inbound port `11434` in Windows Firewall to trusted devices only.

After configuring the Ollama host, set `OLLAMA_BASE_URL` in Holo's `.env` to the Ollama computer's private IP address, for example:

```env
OLLAMA_BASE_URL=http://192.168.1.50:11434
```

The `OLLAMA_HOST` setting belongs to the Ollama computer; `OLLAMA_BASE_URL` belongs to Holo. They are different settings.

## Open Holo on a phone

The easiest remote option is a Cloudflare Quick Tunnel.

1. Start Ollama and Holo on the computer/VPS.
2. Install `cloudflared` from <https://developers.cloudflare.com/cloudflare-one/connections/connect-networks/downloads/>.
3. Open a second terminal on the Holo host and run:

```bash
cloudflared tunnel --url http://localhost:8000
```

4. Cloudflare prints an HTTPS URL. Open that URL on your phone.
5. Allow microphone access when your browser asks.
6. Select **HOLOGRAM**, switch to fullscreen, and place the four-sided prism in front of the center of the phone display.

Quick Tunnel URLs are temporary and can change when the tunnel restarts. Use a named Cloudflare Tunnel for a stable hostname.

If Holo and your phone are on the same trusted Wi-Fi network, you can also try opening `http://<HOLO-COMPUTER-LAN-IP>:8000`. Browser microphone and speech features may require a secure HTTPS context; use an HTTPS tunnel if they do not work over local HTTP.

## Troubleshooting

### Holo says it cannot reach Ollama

- Make sure Ollama is running.
- On the same computer, `OLLAMA_BASE_URL` should normally be `http://127.0.0.1:11434`.
- Check Ollama directly with `ollama list` and `curl http://127.0.0.1:11434/api/tags`.
- If Ollama is on another machine, confirm the private network route, firewall rule, and Ollama `OLLAMA_HOST` configuration.

### Holo reports that no models are installed

Download a chat model:

```bash
ollama pull qwen3:4b
ollama list
```

Then reload Holo or check <http://localhost:8000/api/models> again.

### The model name is not found

1. Run `ollama list`.
2. Copy the exact name from the `NAME` column.
3. Put it in `OLLAMA_MODEL` in `.env`.
4. Restart Holo.

### The model is very slow or fails to load

Choose a smaller model/quantization from the Ollama library. Large models need more RAM/VRAM and disk space. Close other memory-heavy applications and check the hardware requirements of the model you selected.

### `node` or `npm` is not recognized

Install Node.js 20 or newer, close and reopen the terminal, and run:

```bash
node --version
npm --version
```

### Port 8000 is already in use

Change `PORT` in `.env` to an unused port, for example:

```env
PORT=8010
```

Restart Holo and open <http://localhost:8010>.

### Microphone / voice input is not working

- Use a browser that supports the Web Speech API, such as a current version of Chrome or Edge. Firefox support may be limited or unavailable.
- Open Holo through `http://localhost:8000` on the same computer, or use HTTPS (for example, Cloudflare Tunnel) when accessing it remotely. Browsers generally block microphone access on ordinary remote HTTP pages.
- Click the site controls/lock icon beside the browser address and allow microphone access. Also check the operating system's microphone privacy settings.
- Connect a microphone and make sure the correct input device is enabled in system sound settings. Close other apps that may exclusively occupy it.
- Browser speech recognition may use a browser/platform speech service and can require internet access even though the AI chat itself runs through your local Ollama server.
- If the microphone button reports that speech recognition is unsupported, switch to a supported browser. Text chat remains available.

Holo now initializes the microphone interface independently of Ollama model discovery. A slow or offline Ollama server should not prevent the mic button from becoming available.

### Spoken voice sounds wrong or reads emojis

Holo removes emoji decorations, raw URLs, and common Markdown formatting from the text sent to speech synthesis; the original on-screen reply is not changed. The default spoken delivery uses a lower pitch and slightly slower rate for a more robotic style. The actual voice timbre is still supplied by the browser/operating system, so it is not a full vocoder or a guaranteed movie-style robot effect.

Auto mode prefers a masculine voice in the user's language when the device offers one. Use the voice dropdown to select another installed voice. Some devices expose only one voice or do not identify voice gender, so Holo cannot guarantee a specific voice when the system does not provide one.

### Desktop still shows the old avatar

Holo now versions its app assets and asks the browser to revalidate HTML, JavaScript, and CSS on page load. After updating, restart Holo and reload the page. If an older page is still open, close that tab and open Holo again; a hard refresh (`Ctrl+Shift+R` on Windows/Linux) can clear an old cached page.

## Configuration reference

| Variable | Default | Purpose |
|---|---|---|
| `HOST` | `0.0.0.0` | Address the Holo web server binds to |
| `PORT` | `8000` | Holo web server port |
| `OLLAMA_BASE_URL` | `http://127.0.0.1:11434` | Ollama API base URL |
| `OLLAMA_MODEL` | blank | Exact model override; blank enables automatic discovery |

Edit `.env` and restart Holo whenever you change these values. The example file is `.env.example`; copy it to `.env` before starting the app.

## Features and notes

- Connects to a local Ollama service or one reachable over a trusted private network.
- Automatically detects installed Ollama models when `OLLAMA_MODEL` is blank.
- Allows an exact model override through `.env`.
- Browser speech recognition and speech synthesis, with emoji-cleaned replies and a lower-pitched robotic-style voice profile (using installed system voices).
- Animated Three.js holographic android with glowing optics, metallic armor, a pulsing chest core, and basic expression states.
- Four-sided hologram layout for a phone pyramid.
- Responsive UI and fullscreen support.
- Runs on Windows and Linux with Node.js/npm; Python is not required.
- Opens directly without an app password or login.

### Long-running Ollama responses

Holo does not set an application-level timeout for Ollama model discovery or chat generation. The Ollama HTTP client's connection, response-header, and response-body timeouts are disabled.

Chat output is streamed into the interface as Ollama generates it. While a model is loading or thinking before its first token, Holo sends periodic keep-alive events to help keep the browser connection active. Holo does not impose a fixed response-duration limit.

A browser, operating system, network, reverse proxy, hosting provider, or tunnel can still close a connection independently of Holo.

### Access and security

Holo has **no built-in authentication**. Anyone who can reach the Holo web address can use the assistant and send prompts to the configured Ollama server. Keep the Holo port private unless public access is intended. For remote access, use Cloudflare Access, a VPN, or another external access-control layer. Do not expose Ollama's port `11434` directly to the public internet.

### Development and tests

```bash
npm install
npm run check
npm test
```

These commands also work in Windows PowerShell and Command Prompt.

### Privacy

Chat requests are sent from Holo's server to the Ollama endpoint configured in `.env`. Browser speech recognition and speech synthesis depend on browser/platform support and their privacy behavior. Ollama's model runtime is separate from Holo; consult Ollama's own privacy documentation for details about the Ollama configuration you choose.

## License

Released under the MIT License. See [LICENSE](./LICENSE).
