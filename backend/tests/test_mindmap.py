from app.services.mindmap import _prepare_timeline_context


def test_prepare_timeline_context_uses_transcript_chunk_text():
    chunks = [
        {
            "timestamp_label": "00:12",
            "start_time": 12,
            "text": "The video introduces neural networks.",
        }
    ]

    assert _prepare_timeline_context(chunks) == (
        "--- Segment [00:12] (start=12s) ---\n"
        "The video introduces neural networks."
    )
