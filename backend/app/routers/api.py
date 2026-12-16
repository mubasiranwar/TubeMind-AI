import urllib.request
import json
from fastapi import APIRouter, HTTPException
from fastapi.responses import StreamingResponse
from app.schemas import IngestRequest, ChatRequest
from app.services.transcript import extract_video_id, fetch_raw_transcript, build_time_chunks
from app.services.vector_store import get_cached_video, upsert_video_and_chunks
from app.services.mindmap import generate_and_cache_workspace
from app.services.rag_chat import stream_rag_answer

router = APIRouter(prefix="/api", tags=["TubeMind"])


def _fetch_youtube_title(video_id: str) -> str:
    """Lightweight oEmbed lookup to grab the real video title without needing a YouTube Data API key."""
    try:
        oembed_url = f"https://www.youtube.com/oembed?url=https://www.youtube.com/watch?v={video_id}&format=json"
        with urllib.request.urlopen(oembed_url, timeout=4) as resp:
            data = json.loads(resp.read().decode("utf-8"))
            return data.get("title", f"YouTube Video ({video_id})")
    except Exception:
        return f"YouTube Video ({video_id})"


@router.post("/ingest")
def ingest_video(payload: IngestRequest):
    """
    Full ingestion pipeline:
    1. Parse video_id -> 2. Fetch captions -> 3. Chunk into 60s windows ->
    4. Embed into Supabase pgvector -> 5. Generate & cache Mind Map + Chapters.
    """
    try:
        video_id = extract_video_id(payload.url)
    except ValueError as exc:
        raise HTTPException(status_code=400, detail=str(exc))

    # Fast path: if already fully indexed and cached, return immediately
    cached = get_cached_video(video_id)
    if cached and cached.get("mindmap") and cached.get("chapters") and not payload.force_refresh:
        return {
            "status": "cached",
            "video_id": video_id,
            "title": cached["title"],
            "raw_transcript": cached["raw_transcript"],
            "mindmap": cached["mindmap"],
            "chapters": cached["chapters"],
        }

    try:
        raw_transcript = fetch_raw_transcript(video_id)
    except RuntimeError as exc:
        raise HTTPException(status_code=422, detail=str(exc))

    chunks = build_time_chunks(raw_transcript, video_id=video_id, window_seconds=60, overlap_seconds=10)
    title = payload.title or _fetch_youtube_title(video_id)

    upsert_video_and_chunks(
        video_id=video_id,
        title=title,
        raw_transcript=raw_transcript,
        chunks=chunks,
        force_refresh=payload.force_refresh,
    )

    try:
        artifacts = generate_and_cache_workspace(
            video_id=video_id,
            chunks=chunks,
            force_refresh=payload.force_refresh,
        )
    except RuntimeError as exc:
        raise HTTPException(status_code=502, detail=str(exc))

    return {
        "status": "indexed",
        "video_id": video_id,
        "title": title,
        "raw_transcript": raw_transcript,
        "mindmap": artifacts["mindmap"],
        "chapters": artifacts["chapters"],
    }


@router.get("/video/{video_id}")
def get_video_workspace(video_id: str):
    """Retrieves an already-indexed video's transcript, mind map, and chapters."""
    cached = get_cached_video(video_id)
    if not cached:
        raise HTTPException(status_code=404, detail="Video has not been indexed yet.")
    return cached


@router.post("/chat")
def chat_with_video(payload: ChatRequest):
    """Streams timestamp-grounded RAG answers via Server-Sent Events (SSE)."""
    return StreamingResponse(
        stream_rag_answer(
            question=payload.question,
            video_ids=payload.video_ids,
            history=payload.history,
        ),
        media_type="text/event-stream",
        headers={
            "Cache-Control": "no-cache",
            "Connection": "keep-alive",
        },
    )