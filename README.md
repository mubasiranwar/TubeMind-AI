# TubeMind AI

TubeMind AI turns YouTube videos into interactive study workspaces. Paste a video link to get a timestamped transcript, an AI-generated mind map, smart chapters, and a chat that answers questions using the video content.

## Features

- Ingests YouTube videos with available captions and keeps timestamps for each segment.
- Builds an interactive mind map and chronological chapters.
- Stores video metadata and transcript chunks in Supabase for reuse.
- Answers overview and specific questions with context-grounded, timestamped responses.
- Streams chat responses and source references to the React interface.

## Architecture

The application has a React/Vite frontend, a FastAPI backend, and Supabase PostgreSQL with `pgvector` for persistence and semantic search. Groq generates the mind map, chapters, and chat responses; Gemini generates embeddings.

### Video ingestion

1. The frontend submits a YouTube URL to `POST /api/ingest`.
2. FastAPI extracts the video ID, retrieves captions, and combines them into overlapping, timestamped chunks.
3. Gemini embeds the chunks; Supabase stores the video, transcript, and vectors.
4. Groq generates a structured mind map and chapters, which are cached with the video.
5. The frontend displays the transcript, mind map, and chapters alongside the YouTube player.

### Chat and retrieval

For overview questions, the backend builds context from cached chapters and the mind map. For specific questions, LangGraph routes the question, searches for the five closest transcript chunks in Supabase, and can retry retrieval with a rewritten query when the initial results are weak. Groq generates an answer grounded in the selected context. FastAPI streams answer tokens and source timestamps to the frontend using Server-Sent Events (SSE).

The diagram below shows the chat and retrieval workflow:

![TubeMind AI chat and retrieval workflow](backend/app/routers/docs/tubemind-ai-workflow.png)

### Main API routes

| Route | Purpose |
| --- | --- |
| `POST /api/ingest` | Fetches or returns the cached transcript, mind map, and chapters for a YouTube video. |
| `GET /api/video/{video_id}` | Returns the cached workspace for an indexed video. |
| `POST /api/chat` | Streams a context-grounded answer and source timestamps over SSE. |

FastAPI's interactive API documentation is available at `http://127.0.0.1:8000/docs` while the backend is running.

## Requirements

- Python 3.10 or later
- Node.js 20 or later
- A Supabase project with PostgreSQL and `pgvector`
- API keys for Groq and Google Gemini

The backend expects the Supabase `videos` and `video_chunks` tables and the `match_video_chunks` vector-search RPC function. This repository does not currently include a database migration, so provision these objects in your Supabase project before ingesting videos.

## Run locally

### 1. Configure the backend

From the repository root, create a Python environment and install the backend requirements:

```powershell
cd backend
python -m venv .venv
.\.venv\Scripts\Activate.ps1
pip install -r requirements.txt
Copy-Item .env.example .env
```

On macOS or Linux, activate the environment and copy the example file with:

```bash
source .venv/bin/activate
cp .env.example .env
```

Set these values in `backend/.env`:

| Variable | Description |
| --- | --- |
| `GROQ_API_KEY` | Groq API key for generating the mind map, chapters, and chat answers. |
| `SUPABASE_URL` | URL of your Supabase project. |
| `SUPABASE_SERVICE_KEY` | Supabase service key used by the backend. Keep it private. |
| `GEMINI_API_KEY` | Google Gemini API key used to embed transcript chunks and search queries. |

Start the backend from the `backend` directory:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

### 2. Start the frontend

In another terminal, from the repository root:

```bash
cd frontend
npm install
npm run dev
```

Open the local URL printed by Vite (by default, `http://127.0.0.1:5173`). The frontend connects to the backend at `http://127.0.0.1:8000`.

## Development checks

Run backend tests from `backend`:

```bash
python -m pytest
```

The transcript integration test contacts YouTube and requires a video with available captions.

Build the frontend from `frontend`:

```bash
npm run build
```
