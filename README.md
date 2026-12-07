# Vouch

A configurable AI interview platform for individuals and company workspaces. Interviews will run in Vouch or in Teams, Google Meet, and Zoom; coding, puzzles, and written inputs stay in the Vouch workspace.

## Current milestone

The application includes a **local interviewer-agent studio and live voice practice room**:

- Create agents from scratch or from three editable templates.
- Configure roles, candidate levels, technologies, duration, and activities. Interviews currently support English only (`language=en`), enforced by the API.
- Write separate interviewer and evaluator instructions.
- Define weighted evaluation criteria totaling 100%.
- Save resume, audio/video proctoring, hint, and recording preferences.
- Edit drafts, publish immutable configurations, duplicate, search, filter, and archive agents.
- Persist configurations in PostgreSQL with Docker, or SQLite without Docker.
- Conduct microphone-based English interviews with Cohere Nano STT, Ollama LFM3, and Chatterbox Nano neural speech.
- Save interview transcripts, speech audio, and evidence-linked feedback automatically.
- Keep a diagnostic English speech check for the optional offline Cohere endpoint.

This milestone has no authentication or tenant isolation. Use it locally with sample data. Publishing stores a configuration; it does not launch an interviewer. The live room supports spoken practice interviews and evaluation. HR assignments, resume uploads, meeting bots, video recording, proctoring, and code execution are not connected yet. The API rejects startup when `VOUCH_MODE` is set to anything other than `development`.

## Start with Docker

Install Docker Engine/Desktop with Compose v2, then run from the repository root:

```bash
cp .env.example .env
docker compose up --build
```

Open the application at [localhost:3000](http://localhost:3000) and the API reference at [localhost:8000/docs](http://localhost:8000/docs). Ports bind to loopback. Source files are mounted for development; PostgreSQL data uses a named volume. Stop with `docker compose down`. Only remove volumes when you intend to delete local data.

The web Dockerfile also includes a production image target, but the application is not ready for public deployment. Add authentication, workspace authorization, migrations, and deployment hardening first.

## Start without Docker

Prerequisites: Node.js 22+, npm, and Python 3.12+. From the repository root:

```bash
python3 -m venv .venv
.venv/bin/python -m pip install -r services/api/requirements.lock
npm ci --prefix apps/web
```

Start the API in one terminal:

```bash
cd services/api
../../.venv/bin/uvicorn vouch.main:app --reload --host 127.0.0.1 --port 8000
```

Start the web app in another:

```bash
cd apps/web
npm run dev -- --hostname 127.0.0.1
```

After `npm run build` in `apps/web`, use `npm start` to serve the standalone build locally. The start script copies static assets and binds to loopback; override with `VOUCH_WEB_HOST` only for an intentional deployment.

The API creates `services/api/vouch.db` on first startup. To use PostgreSQL, set `DATABASE_URL` to a SQLAlchemy URL using `postgresql+psycopg://`. Tables are bootstrapped during development startup; versioned migrations are a future milestone.

The web app proxies `/api/*` to `API_INTERNAL_URL` (default `http://127.0.0.1:8000`). Configure this variable before starting or building Next.js. Standalone builds retain the proxy destination supplied at build time. The Docker production build defaults to `http://api:8000`; change its `API_INTERNAL_URL` build argument when needed. No provider credentials are needed for the agent studio.

## Checks

```bash
npm --prefix apps/web run typecheck
npm --prefix apps/web run lint
npm --prefix apps/web run format:check
npm --prefix apps/web run build
.venv/bin/ruff check services/api
.venv/bin/ruff format --check services/api
cd services/api
../../.venv/bin/pytest -q
```

Browser tests (after installing Chromium with `cd apps/web && npx playwright install chromium`):

```bash
npm --prefix apps/web run test:e2e
```

Playwright starts its own web/API servers on ports 3100/8100 with a unique temporary SQLite database. Tests cover creation, persistence, publishing, duplication, invalid weights, and mobile overflow. A root `.venv` must already be installed.

API tests use a separate in-memory database, never the development database. They cover configuration validation, persistence through API requests, lifecycle transitions, and independent duplication.

## Structure

```text
apps/web/                Next.js application and interviewer studio
services/api/vouch/      FastAPI routes, validation, and database models
services/api/tests/      API integration and validation tests
compose.yaml             Development web, API, and PostgreSQL services
```

## Live voice interview

Open [the interview room](http://localhost:3000/interview), choose a role or one of your agents, and click **Start voice interview**. Allow microphone access. The interviewer speaks its question, listens to your answer, transcribes it with Cohere, and asks a contextual follow-up using your local Ollama `lfm3:latest` model. Chatterbox Nano with its built-in voice provides local neural English speech output.

Use headphones for echo cancellation. A pause of about 1.8 seconds ends an answer; **Done speaking** sends it immediately. Long answers are split into bounded audio chunks without asking a new question until you stop speaking. You can pause the microphone, replay the question, or interrupt the interviewer by speaking. **End & get feedback** saves the interview and evaluates demonstrated skills against the frozen agent rubric. Empty interviews are not rated.

The live room supports voice practice and an in-app coding notepad. It does not enforce resume or camera requirements from company assessment configurations. Those workflows remain separate future milestones. Agent settings are snapshotted when you start; editing an agent does not change an existing interview.

### Live coding and help

The interviewer can open a coding task directly in Vouch. A coding-only agent starts with a task; in mixed interviews the model decides when an exercise fits, or you can say **“Can we do a coding exercise?”**. The spoken request and notepad are driven by validated model actions.

- The notepad shows the problem, language, and optional starter signature. Tab inserts spaces, and Ctrl/Cmd+S saves immediately.
- Drafts autosave after a short pause. Version checks prevent a stale tab from overwriting a newer draft; a failed save retains the code in the editor.
- Ask **“Can you give me a hint?”** aloud, click **Give me a hint**, or type a question into **Ask for help**. Pending edits save before the interviewer reads your draft.
- Hints begin with a nudge and can progress to explanations or code discussion when requested. Written guidance appears beside the conversation and is also summarized aloud.
- Use **Submit code** to freeze the solution and ask the interviewer to review it. Saved tasks, submissions, and assistance history are restored with the interview.
- While a task is active, quiet coding time does not trigger another question. The microphone stays available for questions and explanations.

**Allow hints and coding help** defaults to on in the practice room and can be disabled before starting. It is an explicit practice-session override; it does not modify the agent's published configuration. Disabled hints are enforced by the API. The evaluator receives submitted code, draft status, and the assistance record so it can distinguish independent work from helped work.

Code is reviewed by the LLM and **is not executed**. The notepad does not claim passing tests or runtime correctness. Isolated execution remains a separate Judge0 milestone. Company resume and camera readiness checks are not enforced in this practice room.

### Prepare the local voice

After preparing Cohere below, install the separate Chatterbox Nano CPU runtime with Python 3.12:

```bash
uv venv --python 3.12 .venv-tts
uv pip install --python .venv-tts/bin/python --index-strategy unsafe-best-match -r services/api/requirements-voice.txt
.venv-tts/bin/python scripts/prepare-voice.py
```

The preparation script downloads the pinned Nano checkpoint revision into `.models/chatterbox-nano` (about 1.9 GB). These are one-time online downloads; startup loads local weights with Hugging Face offline mode enabled. The voice package is pinned to the tested Nano-capable source revision. Ensure `ollama list` includes your imported `lfm3:latest` model, and Ollama is running on port 11434. Override `OLLAMA_MODEL`/`OLLAMA_BASE_URL` when needed.

Build once and start all Vouch services:

```bash
npm --prefix apps/web run build
./scripts/start-local.sh
```

The script starts the API (8000), Cohere (8101), Chatterbox Nano (8102), and web app (3000), bound to loopback. It uses the existing Ollama process and does not stop it. Speech, model, and voice environments are separate. Stop the stack with Ctrl+C. `/interviews/readiness` checks all three model services before enabling the interview.

Nano supports fillers such as “um” and “hmm” in speech text and expressive tags such as `[chuckle]`. Long replies are split into short segments to avoid the model’s generation limit. `CHATTERBOX_THREADS` defaults to 4; `TTS_TIMEOUT_SECONDS` defaults to 600 and the web proxy allows 660 seconds. On the tested laptop, warm CPU runs took 11–13 seconds for about 3 seconds of audio, so replies have noticeable latency. Previously saved speech audio is preserved and replays in its original voice; newly generated audio uses Nano.

Interviews, answer chunks, messages, and evaluation are persisted in the database. Audio is saved by default as WAV speech segments; disabling `record_audio` retains the transcript without retaining audio bytes. Recordings are speech turns, not continuous video or gap-free meeting recordings. Answers are committed before requesting the next LLM response, and retries do not duplicate completed turns.

For Docker, add `compose.voice.yaml` after `compose.speech.yaml`. Voice weights are mounted read-only on the isolated speech network. The API container must be able to reach an Ollama service containing your LFM3 model; a host Ollama bound only to `127.0.0.1` is not reachable through Docker's host gateway. Configure a reachable service explicitly. This container path has not been runtime-tested on this machine because access to the Docker daemon is unavailable.

## Offline English speech: Cohere Transcribe 2.0 Nano

The selected model is [Cohere Transcribe 2.0 Nano](https://huggingface.co/CohereLabs/cohere-transcribe-2.0-nano): **450M parameters (approximately 0.5B)**. The default runs locally on CPU without a speech API key. English is fixed (`language=en`), and transcripts retain fillers and repetitions (`transcript_mode=verbatim`). Existing agents without a language field read as English without rewriting published configurations.

### Prepare once while online

Keep model dependencies separate from the lightweight application environment:

```bash
python3 -m venv .venv-speech
.venv-speech/bin/python -m pip install torch==2.15.0 --index-url https://download.pytorch.org/whl/cpu
.venv-speech/bin/python -m pip install -r services/api/requirements-offline.txt
PYTHONPATH=services/api .venv-speech/bin/python -m vouch.offline_transcribe --download
```

Use Python 3.11+ (the Docker image uses 3.12). The model's new Transformers support is pinned to a source commit in `requirements-offline.txt`. The download helper pins the Nano checkpoint revision and saves only inference files under `.models/cohere-transcribe-2.0-nano/`; model files and the speech environment are excluded from Git and Docker build contexts.

### Transcribe without network access

```bash
PYTHONPATH=services/api .venv-speech/bin/python -m vouch.offline_transcribe ./utterance.wav
```

Inference loads local files only, disables Hugging Face network access and telemetry, and does not execute model repository code. Missing checkpoints fail with a preparation instruction instead of triggering a download. CPU is the default; `--device cuda` can be used with an appropriate PyTorch/CUDA installation. Measure latency on the target machine before using it for live interviews.

### Connect the local model to Vouch

Run the local speech service in its own terminal:

```bash
PYTHONPATH=services/api .venv-speech/bin/uvicorn vouch.local_speech_server:app --host 127.0.0.1 --port 8101
```

Then start the main API with `STT_BASE_URL=http://127.0.0.1:8101/v1` set in its environment. The speech server loads the model once and serializes inference. Open **Project setup → English speech check** to upload a clip. Clips and test transcripts are not persisted by Vouch.

For Docker, prepare the checkpoint as above, then build the images while online:

```bash
docker compose -f compose.yaml -f compose.speech.yaml build
docker compose -f compose.yaml -f compose.speech.yaml up
```

No GPU is required. The speech service mounts the downloaded checkpoint read-only and connects only to an internal Docker network with no external network access. Images and weights must be available before offline startup; ordinary Compose startup does not load the model. Docker runtime validation still requires a host with Docker installed.

The main API sends requests to the locally served model alias `cohere`. `COHERE_STT_MODEL` is response metadata identifying the checkpoint; the offline service itself always loads Nano from `COHERE_MODEL_DIR` (default `.models/cohere-transcribe-2.0-nano`). For a compatible external endpoint, `STT_API_KEY` optionally supplies bearer authentication. No key is needed for local inference. Compose reads `.env`; direct commands require exported environment variables.

```bash
curl http://localhost:8000/speech/status
curl -X POST 'http://localhost:8000/speech/transcriptions?language=en' \
  -H 'Content-Type: audio/wav' --data-binary @utterance.wav
```

HTTP uploads accept uncompressed PCM WAV: mono, 16 kHz, 16-bit, at most 60 seconds and 2 MiB. Other language settings are rejected; selecting English is a decoding instruction, not verification of the spoken language. The CLI accepts local audio formats supported by the processor.

The model has **no native streaming or speaker diarization**. Live meetings still need resampling, VAD/end-of-turn segmentation, interruptions, and participant attribution. The live room adds a separate Chatterbox Nano text-to-speech service. `/speech/status` reports endpoint configuration, not model health. Unit tests use mocked model components; they must not download checkpoints.

## Next milestones

1. Supabase authentication, personal/company workspaces, and enforced membership permissions.
2. Interview assignments with frozen configuration snapshots, resume collection, and readiness checks.
3. Attendee meeting integration and a shared voice interview controller.
4. Extend the live coding notepad with isolated Judge0 execution and richer editor features.
5. Saved interview events, recordings, evaluator reports, and reviewable proctoring observations.
6. Background processing with Celery/Redis and native Vouch voice through LiveKit.

Interview records will be saved by default. Audio and video recording default to enabled in agent configurations. When recording is disabled or unavailable, the interview record must still retain its transcript, submissions, evaluation, and recording status. Proctoring observations must stay separate from skill scores.
