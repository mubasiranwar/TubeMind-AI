from app.services.transcript import extract_video_id, fetch_raw_transcript, build_time_chunks
from app.services.vector_store import upsert_video_and_chunks, search_similar_chunks


def test_ingest_and_semantic_retrieval():
    video_id = extract_video_id("https://www.youtube.com/watch?v=aircAruvnKk")
    raw = fetch_raw_transcript(video_id)
    chunks = build_time_chunks(raw, video_id=video_id)

    # First call indexes into Supabase pgvector
    result = upsert_video_and_chunks(
        video_id=video_id,
        title="But what is a neural network? | Deep learning chapter 1",
        raw_transcript=raw,
        chunks=chunks,
    )
    assert result["status"] in ("indexed", "cached")

    # Second call should immediately hit the cache
    cached_result = upsert_video_and_chunks(
        video_id=video_id,
        title="But what is a neural network? | Deep learning chapter 1",
        raw_transcript=raw,
        chunks=chunks,
    )
    assert cached_result["status"] == "cached"

    # Query vector store for a specific topic and check returned timestamp window
    matches = search_similar_chunks(
        query="When do they explain weights, biases, and the sigmoid function?",
        video_ids=[video_id],
        top_k=3,
    )
    assert len(matches) == 3
    print(f"\nTop match at [{matches[0]['timestamp_label']}] (similarity: {matches[0]['similarity']:.3f}):")
    print(matches[0]["content"][:250] + "...")