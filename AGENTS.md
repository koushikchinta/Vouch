# Repository Guidelines

## Project Structure & Module Organization

`apps/web/` contains the Next.js App Router frontend: routes and global styles live in `app/`, `components/` holds the editor and template gallery, while agent types, API helpers, and templates live in `lib/`. `services/api/vouch/` contains the FastAPI application, Pydantic schemas, and SQLAlchemy models. Tests live in `services/api/tests/`. `vouch/interviews.py` runs saved voice interviews with Ollama LFM3; local services use Cohere Nano and Chatterbox Nano. `compose.yaml` connects web, API, and PostgreSQL.

## Build, Test, and Development Commands

- `docker compose up --build`: start the local application with PostgreSQL and source mounts.
- `npm ci --prefix apps/web`: install locked frontend dependencies.
- `npm --prefix apps/web run dev`: start the frontend on port 3000.
- `npm --prefix apps/web run build`: compile the production web bundle.
- `npm --prefix apps/web run typecheck` and `npm --prefix apps/web run lint`: check TypeScript and ESLint rules.
- Install Python dependencies with `.venv/bin/python -m pip install -r services/api/requirements.lock`.
- From `services/api/`, run `../../.venv/bin/uvicorn vouch.main:app --reload` or `../../.venv/bin/pytest -q`.
- `.venv/bin/ruff check services/api` and `.venv/bin/ruff format services/api`: lint and format Python.

## Coding Style & Naming Conventions

Use strict TypeScript, PascalCase React components, and camelCase functions. Use four-space Python indentation, snake_case modules/functions, and typed Pydantic schemas for API boundaries. Prettier formats frontend code (`npm --prefix apps/web run format`). Ruff enforces Python formatting with a 100-character line target. Interviews currently support English only (`en`). Keep frontend API types aligned with backend schemas. Validate configuration on the server, regardless of browser validation.

## Testing Guidelines

Use pytest and FastAPI TestClient for behavior tests named `test_*.py`. Tests must use an isolated database. Cover lifecycle rules and invalid configurations when changing agent behavior. Run frontend type checks, lint, and production builds for frontend changes. Playwright tests in `apps/web/e2e/` cover the browser workflow; run `npm --prefix apps/web run test:e2e`. No coverage threshold is set. Mock models in ordinary tests; keep real-model checks isolated.

## Commit & Pull Request Guidelines

Use imperative commit subjects, such as `Add agent publishing`. Describe behavior changes, verification results, and remaining integration limits. Include screenshots for UI changes and link relevant issues.

## Security & Configuration

The current application is a local development workspace without authentication. Bind ports to loopback. Never present saved configuration preferences as functioning proctoring or recording. Never commit secrets, databases, or resumes. Optional `compose.speech.yaml` runs Nano on CPU. Offline inference uses local weights; ordinary tests must not download them. Preserve published configuration immutability and keep proctoring observations separate from skill ratings.
