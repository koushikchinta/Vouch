#!/usr/bin/env bash
set -eu
vouch_root="$(cd -- "$(dirname -- "$0")/.." && pwd)"
cd "$vouch_root"
export PYTHONPATH="$vouch_root/services/api"
export COHERE_MODEL_DIR="${COHERE_MODEL_DIR:-$vouch_root/.models/cohere-transcribe-2.0-nano}"
export CHATTERBOX_MODEL_DIR="${CHATTERBOX_MODEL_DIR:-$vouch_root/.models/chatterbox-nano}"
export CHATTERBOX_THREADS="${CHATTERBOX_THREADS:-4}"
export STT_BASE_URL="${STT_BASE_URL:-http://127.0.0.1:8101/v1}"
export TTS_BASE_URL="${TTS_BASE_URL:-http://127.0.0.1:8102}"
export OLLAMA_MODEL="${OLLAMA_MODEL:-lfm3:latest}"
export DATABASE_URL="${DATABASE_URL:-sqlite:///$vouch_root/services/api/vouch.db}"
export HF_HOME="${HF_HOME:-$vouch_root/.models/.hf-cache}"
.venv-speech/bin/uvicorn vouch.local_speech_server:app --host 127.0.0.1 --port 8101 &
vouch_stt_pid=$!
HF_HUB_OFFLINE=1 HF_HUB_DISABLE_TELEMETRY=1 .venv-tts/bin/uvicorn vouch.local_voice_server:app --host 127.0.0.1 --port 8102 &
vouch_tts_pid=$!
.venv/bin/uvicorn vouch.main:app --host 127.0.0.1 --port 8000 &
vouch_api_pid=$!
trap 'kill "$vouch_api_pid" "$vouch_stt_pid" "$vouch_tts_pid" 2>/dev/null || true' EXIT
cd apps/web
npm run start
