"""Embedding generation and Supabase vector-store operations."""
import math
import re
import time
import httpx
from supabase import create_client, Client
from app.config import get_settings

GEMINI_EMBED_URL = "https://generativelanguage.googleapis.com/v1beta/models/{model}:batchEmbedContents"
BATCH_SIZE = 50  # Gemini allows 100 per request; smaller batches spread the free per-minute quota
MAX_RATE_LIMIT_WAITS = 5


def get_supabase() -> Client:
    settings = get_settings()
    return create_client(settings.supabase_url, settings.supabase_service_key)


def _normalize(vec: list[float]) -> list[float]:
    # Gemini only pre-normalizes full 3072-dim output; reduced sizes (768) must be normalized.
    norm = math.sqrt(sum(x * x for x in vec)) or 1.0
    return [x / norm for x in vec]


def _retry_delay_seconds(resp: httpx.Response) -> float:
    match = re.search(r'"retryDelay":\s*"(\d+(?:\.\d+)?)s"', resp.text)
    return min(float(match.group(1)) + 1, 65) if match else 30


def _embed(texts: list[str], task_type: str) -> list[list[float]]:
    settings = get_settings()
    if not settings.gemini_api_key:
        raise RuntimeError(
            "GEMINI_API_KEY is missing. Create a free key at https://aistudio.google.com/apikey "
            "and add GEMINI_API_KEY=... to backend/.env"
        )
    model = settings.embedding_model
    vectors: list[list[float]] = []
    with httpx.Client(timeout=60) as client:
        for i in range(0, len(texts), BATCH_SIZE):
            batch = texts[i:i + BATCH_SIZE]
            body = {
                "requests": [
                    {
                        "model": f"models/{model}",
                        "content": {"parts": [{"text": t.replace("\n", " ")}]},
                        "taskType": task_type,
                        "outputDimensionality": settings.embedding_dimensions,
                    }
                    for t in batch
                ]
            }
            for waits in range(MAX_RATE_LIMIT_WAITS + 1):
                resp = client.post(
                    GEMINI_EMBED_URL.format(model=model),
                    headers={"x-goog-api-key": settings.gemini_api_key},
                    json=body,
                )
                if resp.status_code != 429:
                    break
                if waits == MAX_RATE_LIMIT_WAITS:
                    raise RuntimeError(
                        "Gemini embedding rate limit reached (free tier), possibly the daily quota. "
                        "Try again later."
                    )
                # Free tier has a per-minute quota: wait as long as Gemini asks (or 30s), then retry.
                time.sleep(_retry_delay_seconds(resp))
            resp.raise_for_status()
            vectors.extend(_normalize(e["values"]) for e in resp.json()["embeddings"])
    return vectors


def embed_texts(texts: list[str]) -> list[list[float]]:
    """Embeds transcript chunks into 768-dimensional vectors with Google's free Gemini embedding API."""
    if not texts:
        return []
    return _embed(texts, task_type="RETRIEVAL_DOCUMENT")


def embed_query(text: str) -> list[float]:
    """Embeds a user question; Gemini tunes the vector for search via the RETRIEVAL_QUERY task type."""
    return _embed([text], task_type="RETRIEVAL_QUERY")[0]


def get_cached_video(video_id: str) -> dict | None:
    """Returns cached video row if already indexed, else None."""
    sb = get_supabase()
    res = sb.table("videos").select("*").eq("video_id", video_id).execute()
    return res.data[0] if res.data else None


def upsert_video_and_chunks(
    video_id: str,
    title: str,
    raw_transcript: list[dict],
    chunks: list[dict],
    force_refresh: bool = False,
) -> dict:
    """
    Stores video metadata + raw transcript and indexes 60s time-tagged chunks into pgvector.
    Skips re-embedding if video_id already exists unless force_refresh=True.
    """
    existing = get_cached_video(video_id)
    if existing and not force_refresh:
        return {"status": "cached", "video_id": video_id, "chunk_count": len(chunks)}

    sb = get_supabase()

    # 1. Upsert parent video record
    sb.table("videos").upsert({
        "video_id": video_id,
        "title": title,
        "raw_transcript": raw_transcript,
    }).execute()

    # 2. Clear old chunks if refreshing
    sb.table("video_chunks").delete().eq("video_id", video_id).execute()

    # 3. Generate embeddings in batch and insert into video_chunks
    texts = [c["text"] for c in chunks]
    vectors = embed_texts(texts)

    rows = []
    for chunk, vec in zip(chunks, vectors):
        rows.append({
            "video_id": video_id,
            "chunk_index": chunk["chunk_index"],
            "start_time": chunk["start_time"],
            "end_time": chunk["end_time"],
            "timestamp_label": chunk["timestamp_label"],
            "content": chunk["text"],
            "embedding": vec,
        })

    sb.table("video_chunks").insert(rows).execute()
    return {"status": "indexed", "video_id": video_id, "chunk_count": len(rows)}


def search_similar_chunks(
    query: str,
    video_ids: list[str],
    top_k: int = 5,
) -> list[dict]:
    """Embeds the user's question and fetches the top-k matching time windows from Supabase."""
    query_vec = embed_query(query)
    sb = get_supabase()

    res = sb.rpc(
        "match_video_chunks",
        {
            "query_embedding": query_vec,
            "filter_video_ids": video_ids,
            "match_count": top_k,
        },
    ).execute()

    return res.data or []