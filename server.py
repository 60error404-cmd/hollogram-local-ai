from __future__ import annotations

import hmac
import os
import secrets
from pathlib import Path
from typing import Literal

import httpx
from dotenv import load_dotenv
from fastapi import FastAPI, HTTPException, Request
from fastapi.responses import JSONResponse
from fastapi.staticfiles import StaticFiles
from pydantic import BaseModel, Field
from starlette.middleware.sessions import SessionMiddleware

ROOT = Path(__file__).resolve().parent
load_dotenv(ROOT / ".env")

OLLAMA_BASE_URL = os.getenv("OLLAMA_BASE_URL", "http://127.0.0.1:11434").rstrip("/")
OLLAMA_TIMEOUT = float(os.getenv("OLLAMA_TIMEOUT", "180"))
APP_PASSWORD = os.getenv("APP_PASSWORD", "")
SESSION_SECRET = os.getenv("SESSION_SECRET", "")

if not APP_PASSWORD:
    APP_PASSWORD = secrets.token_urlsafe(12)
    print("\n[Holo Assistant] Temporary app password (save this):", APP_PASSWORD)
    print("Set APP_PASSWORD in .env to use a permanent password.\n")
if not SESSION_SECRET:
    SESSION_SECRET = secrets.token_urlsafe(32)
    print("[Holo Assistant] SESSION_SECRET was generated for this run. Set it in .env to keep sessions stable.\n")

app = FastAPI(title="Ollama Holo Assistant", version="1.0.0")
app.add_middleware(
    SessionMiddleware,
    secret_key=SESSION_SECRET,
    same_site="lax",
    https_only=False,  # Local origin is HTTP; Cloudflare provides HTTPS to remote browsers.
    session_cookie="holo_session",
    max_age=60 * 60 * 24 * 14,
)


class LoginBody(BaseModel):
    password: str = Field(min_length=1, max_length=256)


class ChatMessage(BaseModel):
    role: Literal["system", "user", "assistant"]
    content: str = Field(min_length=1, max_length=20000)


class ChatBody(BaseModel):
    model: str = Field(min_length=1, max_length=200)
    messages: list[ChatMessage] = Field(min_length=1, max_length=40)
    temperature: float = Field(default=0.7, ge=0.0, le=1.5)


def require_login(request: Request) -> None:
    if not request.session.get("authenticated"):
        raise HTTPException(status_code=401, detail="Please unlock the assistant first.")


@app.get("/api/status")
async def status(request: Request):
    return {
        "app": "Ollama Holo Assistant",
        "auth_required": True,
        "authenticated": bool(request.session.get("authenticated")),
        "ollama_url": OLLAMA_BASE_URL,
    }


@app.post("/api/login")
async def login(body: LoginBody, request: Request):
    if not hmac.compare_digest(body.password.encode("utf-8"), APP_PASSWORD.encode("utf-8")):
        raise HTTPException(status_code=401, detail="That password is not correct.")
    request.session.clear()
    request.session["authenticated"] = True
    return {"ok": True}


@app.post("/api/logout")
async def logout(request: Request):
    request.session.clear()
    return {"ok": True}


@app.get("/api/models")
async def models(request: Request):
    require_login(request)
    try:
        async with httpx.AsyncClient(timeout=12.0) as client:
            response = await client.get(f"{OLLAMA_BASE_URL}/api/tags")
            response.raise_for_status()
            data = response.json()
        names = [model.get("name") for model in data.get("models", []) if model.get("name")]
        return {"models": names}
    except httpx.ConnectError as exc:
        raise HTTPException(
            status_code=503,
            detail=f"Cannot reach Ollama at {OLLAMA_BASE_URL}. Start Ollama and check OLLAMA_BASE_URL.",
        ) from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Ollama model list failed: {exc}") from exc


@app.post("/api/chat")
async def chat(body: ChatBody, request: Request):
    require_login(request)
    payload = {
        "model": body.model,
        "messages": [message.model_dump() for message in body.messages],
        "stream": False,
        "options": {"temperature": body.temperature},
        "keep_alive": "10m",
    }
    try:
        async with httpx.AsyncClient(timeout=OLLAMA_TIMEOUT) as client:
            response = await client.post(f"{OLLAMA_BASE_URL}/api/chat", json=payload)
            response.raise_for_status()
            data = response.json()
        answer = data.get("message", {}).get("content", "").strip()
        if not answer:
            raise HTTPException(status_code=502, detail="Ollama returned an empty reply.")
        return {"reply": answer, "model": body.model}
    except httpx.ConnectError as exc:
        raise HTTPException(status_code=503, detail="Ollama is not running or is unreachable.") from exc
    except httpx.TimeoutException as exc:
        raise HTTPException(
            status_code=504,
            detail="Ollama took too long to reply. Try a smaller model or increase OLLAMA_TIMEOUT in .env.",
        ) from exc
    except httpx.HTTPStatusError as exc:
        detail = exc.response.text[:1000] or str(exc)
        raise HTTPException(status_code=502, detail=f"Ollama error: {detail}") from exc
    except httpx.HTTPError as exc:
        raise HTTPException(status_code=502, detail=f"Could not complete the Ollama request: {exc}") from exc


@app.get("/api/health")
async def health():
    return JSONResponse({"ok": True, "service": "holo-assistant"})


app.mount("/", StaticFiles(directory=ROOT / "static", html=True), name="static")
