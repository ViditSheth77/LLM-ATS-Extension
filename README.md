# LLM Trust Lens + ATS Resume Checker

Phase 0 delivered the Chrome extension shell for Trust Lens and the ATS Resume Checker. Phase 3 adds a FastAPI backend with optional DeepSeek-V3 (Ollama) or OpenAI-compatible inference while preserving deterministic client-side fallbacks whenever the backend or LLM is unavailable. Phase 4 (this update) moves both tools into an in-page overlay so the analysis runs directly on the site you are viewing.

## Structure

- `extension/`: Manifest V3 extension (popup, service worker, content script, in-page overlay for Trust + ATS).
- `backend/`: FastAPI service that mirrors the frontend analyzers and optionally offloads to DeepSeek-V3.

## Run the Backend

```bash
cd backend
python -m venv .venv && source .venv/bin/activate  # optional but recommended
pip install -r requirements.txt
uvicorn main:app --reload
```

Endpoints (http://localhost:8000):
- `POST /trust/analyze`
- `POST /ats/analyze`

The extension hits these endpoints first with a 1.2 s timeout; on any error/timeout, it falls back to the deterministic logic that already runs locally inside the overlay.

## Load the Extension (Unpacked)

1. Open `chrome://extensions`.
2. Toggle on **Developer mode** (top-right).
3. Click **Load unpacked** and select the `extension/` folder.
4. Pin the toolbar icon. The popup still shows exactly two actions: Trust Lens and ATS Resume Checker. These buttons now inject an in-page drawer into the current tab instead of opening a new tab.

## Development Notes

- `contentScript.js` now acts as a lightweight bridge that injects the reusable `inpage/overlay.js` module. It posts messages between the popup and the in-page drawer.
- `inpage/overlay.js` owns the right-hand drawer UI for both Trust Lens and ATS Resume Checker. It mounts inside a Shadow DOM so the host page styles are isolated.
- The overlay first calls the FastAPI backend via `http://localhost:8000` with a 1.2 s timeout. On failure, it executes the deterministic analyzers locally, so both features remain offline-capable.
- The overlay shell prevents duplicates, responds to ESC/close, and keeps the host page scrollable.
- No resume, JD, or trust text is stored—everything is processed per request in-memory.

## Test the Overlay Workflows

1. **Start backend (optional but recommended):**
   ```bash
   cd backend
   pip install -r requirements.txt
   uvicorn main:app --reload --host 127.0.0.1 --port 8000
   ```
2. **Load the Chrome extension** (steps above) and ensure the popup shows the two main buttons.
3. **Trust Lens workflow**
   - Navigate to any normal `http/https` webpage (not `chrome://`).
   - Highlight a block of text.
   - Open the popup → click **Trust Lens**. A right-side drawer slides in on the current page.
   - Keep “Use selected text” enabled for auto-grab; paste into the textarea if no text is selected.
   - Click **Run Trust Lens** and verify score, explanation, colored highlights with tooltips, suggestions, the optional rewrite, and the **Understand & Convert** card (text nature chip, conversion dropdown + output, and layman explanation with copy buttons).
4. **ATS Resume Checker workflow**
   - On the same or another page, open the popup → click **ATS Resume Checker**.
   - Paste resume text (or upload `.txt`) and paste a job description. Try the **Auto-extract from page** button while viewing a posting.
   - Click **Check ATS Match** to view score, matched/missing chips, formatting risks, bullet feedback, suggestions, and rewritten bullets.
5. **Backend fallback**
   - Stop `uvicorn` (Ctrl+C) and repeat the Trust Lens + ATS flows. Both drawers should continue to work via the local deterministic analyzers with no console errors.

## Enable DeepSeek-V3 via Ollama (Optional LLM Mode)

1. Install [Ollama](https://ollama.com/) (version **0.5.5+**).
2. Pull the model:
   ```bash
   ollama pull deepseek-v3
   ```
3. Copy `.env.example` to `.env` inside `backend/` and set:
   ```
   OLLAMA_BASE_URL=http://localhost:11434
   OLLAMA_MODEL=deepseek-v3
   ```
4. Restart `uvicorn`. When the LLM produces valid JSON, its result is returned; otherwise, the backend falls back to deterministic analysis automatically.

### Optional OpenAI-Compatible / vLLM Mode
Set `OPENAI_BASE_URL`, `OPENAI_API_KEY`, and `OPENAI_MODEL` in `backend/.env` to call a `/v1/chat/completions` endpoint. JSON-only responses are enforced, and deterministic fallbacks still apply on any error.

## Privacy & Storage

- No permanent storage exists in the extension or backend—each request is processed in-memory and discarded immediately.
- When the backend is running without LLM env vars, all computation stays on your machine.
- When LLM mode is enabled, only the submitted text is sent to your self-hosted Ollama or OpenAI-compatible endpoint. No third-party analytics or telemetry is included.
