"""YouTube transcript extraction and timestamp chunking."""
import re
from urllib.parse import urlparse, parse_qs
from youtube_transcript_api import YouTubeTranscriptApi, TranscriptsDisabled, NoTranscriptFound


def extract_video_id(url_or_id: str) -> str:
    """Extracts the 11-character YouTube video ID from standard, short, embed, or shorts URLs."""
    value = url_or_id.strip()
    if re.fullmatch(r"[A-Za-z0-9_-]{11}", value):
        return value

    parsed = urlparse(value)
    host = (parsed.hostname or "").lower()

    if host in ("youtu.be", "www.youtu.be"):
        video_id = parsed.path.lstrip("/").split("/")[0]
    elif "youtube.com" in host:
        if parsed.path == "/watch":
            video_id = parse_qs(parsed.query).get("v", [""])[0]
        elif parsed.path.startswith(("/embed/", "/shorts/", "/v/")):
            video_id = parsed.path.split("/")[2]
        else:
            video_id = ""
    else:
        video_id = ""

    if not re.fullmatch(r"[A-Za-z0-9_-]{11}", video_id):
        raise ValueError(f"Could not extract a valid 11-character YouTube video ID from: {url_or_id}")
    return video_id


def format_timestamp(seconds: float) -> str:
    """Converts float seconds into MM:SS or HH:MM:SS format."""
    total_sec = max(0, int(seconds))
    hours, remainder = divmod(total_sec, 3600)
    minutes, secs = divmod(remainder, 60)
    if hours > 0:
        return f"{hours:02d}:{minutes:02d}:{secs:02d}"
    return f"{minutes:02d}:{secs:02d}"


def fetch_raw_transcript(video_id: str, languages: list[str] | None = None) -> list[dict]:
    """
    Fetches timed transcript segments from YouTube.
    Returns a list of dicts: [{'text': str, 'start': float, 'duration': float}, ...]
    """
    preferred_langs = languages or ["en", "en-US", "en-GB"]
    ytt = YouTubeTranscriptApi()

    try:
        transcript_list = ytt.list(video_id)
        # Prefer manually created captions over auto-generated captions for higher accuracy
        try:
            transcript_obj = transcript_list.find_manually_created_transcript(preferred_langs)
        except NoTranscriptFound:
            try:
                transcript_obj = transcript_list.find_generated_transcript(preferred_langs)
            except NoTranscriptFound:
                # Fallback to the first available transcript in any language
                transcript_obj = next(iter(transcript_list))

        fetched = transcript_obj.fetch()
        raw_segments = fetched.to_raw_data()
    except (TranscriptsDisabled, StopIteration) as exc:
        raise RuntimeError(f"No captions/transcript available for video '{video_id}'.") from exc

    cleaned = []
    for seg in raw_segments:
        clean_text = re.sub(r"\s+", " ", seg["text"]).strip()
        if clean_text:
            cleaned.append({
                "text": clean_text,
                "start": round(float(seg["start"]), 2),
                "duration": round(float(seg.get("duration", 0.0)), 2),
            })
    return cleaned


def build_time_chunks(
    segments: list[dict],
    video_id: str,
    window_seconds: int = 60,
    overlap_seconds: int = 10,
) -> list[dict]:
    """
    Merges raw 2-4s caption snippets into ~60s overlapping chunks with inline [MM:SS] tags.
    Each chunk keeps exact start_time and end_time metadata for vector filtering and UI seeking.
    """
    if not segments:
        return []

    chunks = []
    n = len(segments)
    idx = 0

    while idx < n:
        chunk_start = segments[idx]["start"]
        target_end = chunk_start + window_seconds
        tagged_lines = []
        cursor = idx
        last_timestamp_tagged = -10.0

        while cursor < n and segments[cursor]["start"] <= target_end:
            seg = segments[cursor]
            # Inject an inline [MM:SS] marker every ~12 seconds so the LLM can pinpoint exact moments
            if seg["start"] - last_timestamp_tagged >= 12.0 or cursor == idx:
                tagged_lines.append(f"[{format_timestamp(seg['start'])}] {seg['text']}")
                last_timestamp_tagged = seg["start"]
            else:
                tagged_lines.append(seg["text"])
            cursor += 1

        last_seg = segments[cursor - 1]
        chunk_end = round(last_seg["start"] + last_seg["duration"], 2)

        chunks.append({
            "video_id": video_id,
            "chunk_index": len(chunks),
            "start_time": int(chunk_start),
            "end_time": int(chunk_end),
            "timestamp_label": format_timestamp(chunk_start),
            "text": " ".join(tagged_lines),
        })

        if cursor >= n:
            break

        # Rewind cursor slightly to create overlap so concepts spanning boundaries aren't split
        next_start_threshold = max(chunk_start + 15.0, target_end - overlap_seconds)
        next_idx = cursor
        while next_idx > idx + 1 and segments[next_idx - 1]["start"] >= next_start_threshold:
            next_idx -= 1
        idx = next_idx

    return chunks