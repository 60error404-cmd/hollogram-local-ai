#!/usr/bin/env bash
set -euo pipefail
cd "$(dirname "$0")"

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js 20 or newer is required. Install Node.js and npm first."
  exit 1
fi
if ! command -v npm >/dev/null 2>&1; then
  echo "npm was not found. Install the Node.js package that includes npm."
  exit 1
fi

node_major="$(node -p "Number(process.versions.node.split('.')[0])")"
if [ "$node_major" -lt 20 ]; then
  echo "Node.js 20 or newer is required. Detected: $(node --version)"
  exit 1
fi

if [ ! -f .env ]; then
  cp .env.example .env
  echo "Created .env from .env.example."
  echo "Edit .env only if you need to change your Ollama URL or preferred model."
fi

npm install
npm start
