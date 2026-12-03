# Holo — Local Ollama Hologram Assistant

Holo is a local-first voice assistant powered by an Ollama model running on your own computer. It includes an animated 3D human avatar, basic facial-expression states, browser voice input/output, a four-sided phone-hologram view, and a mobile fullscreen control.

## Quick start

1. Download and extract [holo-source.zip](./holo-source.zip).
2. Open the extracted `ollama-holo-assistant` folder.
3. Install and start [Ollama](https://ollama.com/), then download a model, for example:

   ```bash
   ollama pull qwen2.5:3b
   ```

4. Copy `.env.example` to `.env` and set a private `APP_PASSWORD` and long random `SESSION_SECRET`.
5. Run `./run.sh` on Linux/macOS or `run.bat` on Windows.
6. Open http://localhost:8000 and unlock Holo using the password configured in `.env`.

## Open Holo on your phone

With the app running locally, open another terminal on the same computer and run:

```bash
cloudflared tunnel --url http://localhost:8000
```

Open the HTTPS `trycloudflare.com` URL printed by Cloudflare on your phone. Use Chrome on Android, allow microphone access, select **HOLOGRAM**, and tap the fullscreen control. Put the clear four-sided pyramid over the centre of the phone display.

Keep both the app and tunnel processes running. Quick Tunnel URLs are temporary. For a stable address, configure a named Cloudflare Tunnel and consider Cloudflare Access.

## Notes

- Ollama remains on the computer; the phone only opens the web interface.
- Never expose Ollama's port directly to the public internet.
- Set a private app password and session secret before starting a tunnel.
- Voice recognition depends on browser support; text chat remains available when it is unavailable.
- The avatar is procedural Three.js artwork, not a photorealistic human scan.
- The physical transparent pyramid is not included.

See the full README inside the ZIP for configuration, troubleshooting, voice commands, and privacy notes.
