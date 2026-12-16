"""Tests for URL parsing and transcript chunking."""
import pytest
from app.services.transcript import extract_video_id, fetch_raw_transcript, build_time_chunks


def test_extract_video_id_formats():
    assert extract_video_id("https://www.youtube.com/watch?v=dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_video_id("https://youtu.be/dQw4w9WgXcQ?t=42") == "dQw4w9WgXcQ"
    assert extract_video_id("https://www.youtube.com/shorts/dQw4w9WgXcQ") == "dQw4w9WgXcQ"
    assert extract_video_id("dQw4w9WgXcQ") == "dQw4w9WgXcQ"

    with pytest.raises(ValueError):
        extract_video_id("https://example.com/not-a-video")


def test_live_transcript_chunking():
    # Uses a short, reliable public tech video with English captions
    video_id = extract_video_id("https://www.youtube.com/watch?v=aircAruvnKk")
    raw_segments = fetch_raw_transcript(video_id)
    assert len(raw_segments) > 20

    chunks = build_time_chunks(raw_segments, video_id=video_id, window_seconds=60, overlap_seconds=10)
    assert len(chunks) > 5
    assert chunks[0]["start_time"] == int(raw_segments[0]["start"])
    assert "[00:" in chunks[0]["text"]

    # Print sample output when running pytest -s
    print(f"\nFetched {len(raw_segments)} raw lines -> {len(chunks)} chunks.")
    print(f"Sample Chunk 1 ({chunks[1]['timestamp_label']} -> {chunks[1]['end_time']}s):")
    print(chunks[1]["text"][:300] + "...")