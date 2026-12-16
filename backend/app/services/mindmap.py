import json
import logging
import re
from groq import RateLimitError
from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage
from app.config import get_settings
from app.schemas import VideoWorkspaceArtifacts
from app.services.transcript import format_timestamp
from app.services.vector_store import get_supabase, get_cached_video


def _format_segment(chunk: dict) -> str:
    # Freshly built chunks carry their transcript under "text"; rows read back
    # from Supabase store the same thing under "content". Accept either.
    body = chunk.get("text") or chunk.get("content") or ""
    return f"--- Segment [{chunk['timestamp_label']}] (start={chunk['start_time']}s) ---\n{body}"


def _prepare_timeline_context(chunks: list[dict], max_chars: int = 24000) -> str:
    combined = "\n\n".join(_format_segment(c) for c in chunks)
    if len(combined) <= max_chars:
        return combined
    step = max(1, len(chunks) // 30)
    sampled = chunks[::step]
    return "\n\n".join(_format_segment(c) for c in sampled)[:max_chars]


_OUTPUT_TEMPLATE = json.dumps({
    "mindmap": {
        "root_label": "Core thesis of the video",
        "root_summary": "One sentence summary.",
        "branches": [{
            "id": "b1",
            "label": "Main theme",
            "timestamp_seconds": 0,
            "summary": "One sentence.",
            "children": [{"id": "b1-1", "label": "Sub topic", "timestamp_seconds": 30, "summary": "One sentence."}],
        }],
    },
    "chapters": [{"title": "Chapter title", "start_seconds": 0, "timestamp_label": "00:00", "key_takeaway": "One sentence."}],
}, indent=1)


def _drop_malformed_items(raw: dict) -> dict:
    """Repair small, common shape mistakes from the model instead of failing the whole generation:
    empty strings where a branch/leaf/chapter object belongs, and misplaced "chapters"."""
    if not isinstance(raw, dict):
        return raw
    mindmap = raw.get("mindmap")
    # Sometimes "chapters" ends up nested inside "mindmap"; lift it back to the top level.
    if "chapters" not in raw and isinstance(mindmap, dict) and "chapters" in mindmap:
        raw["chapters"] = mindmap.pop("chapters")
    if isinstance(mindmap, dict) and isinstance(mindmap.get("branches"), list):
        branches = [b for b in mindmap["branches"] if isinstance(b, dict)]
        for b in branches:
            if isinstance(b.get("children"), list):
                b["children"] = [c for c in b["children"] if isinstance(c, dict)]
        mindmap["branches"] = branches
    if isinstance(raw.get("chapters"), list):
        raw["chapters"] = [c for c in raw["chapters"] if isinstance(c, dict)]
    return raw


def generate_and_cache_workspace(
    video_id: str,
    chunks: list[dict],
    force_refresh: bool = False,
) -> dict:
    cached = get_cached_video(video_id)
    if cached and cached.get("mindmap") and cached.get("chapters") and not force_refresh:
        return {
            "mindmap": cached["mindmap"],
            "chapters": cached["chapters"],
        }

    settings = get_settings()
    # JSON mode guarantees syntactically valid JSON. gpt-oss's tool-calling mode often emitted
    # JSON with mismatched brackets for this nested schema, which Groq rejects outright.
    llm = ChatGroq(
        model=settings.groq_main_model,
        api_key=settings.groq_api_key,
        temperature=0.2,
        # gpt-oss is a reasoning model: hidden reasoning and the answer share one output budget.
        max_tokens=8192,
        reasoning_effort="low",
        model_kwargs={"response_format": {"type": "json_object"}},
    )

    timeline_text = _prepare_timeline_context(chunks)

    system_prompt = (
        "You are an expert knowledge architect. Analyze the provided timestamped YouTube transcript "
        "and produce two structured artifacts:\n"
        "1. A hierarchical mind map (`mindmap`) with 4 to 6 main `branches`, each containing 2 to 4 `children` leaf topics. "
        "Every branch and leaf MUST include the accurate `timestamp_seconds` (integer seconds) where that topic begins.\n"
        "2. Chronological `chapters` (5 to 8 chapters) covering the full arc of the video with `start_seconds`, "
        "`timestamp_label` (MM:SS), and a crisp `key_takeaway`.\n"
        "Keep every label short and every summary/takeaway to one concise sentence.\n\n"
        "Respond with ONLY a JSON object with exactly two top-level keys, \"mindmap\" and \"chapters\" "
        "(chapters is NOT inside mindmap), shaped like this:\n"
        f"{_OUTPUT_TEMPLATE}"
    )

    messages = [
        SystemMessage(content=system_prompt),
        HumanMessage(content=f"Video Transcript Timeline:\n\n{timeline_text}"),
    ]
    attempts = 4
    for attempt in range(1, attempts + 1):
        try:
            raw = json.loads(llm.invoke(messages).content)
            parsed = VideoWorkspaceArtifacts.model_validate(_drop_malformed_items(raw))
            break
        except RateLimitError as exc:
            # Retrying won't help until Groq's quota resets; say so plainly.
            wait = re.search(r"try again in ([\w.]+)", str(exc))
            raise RuntimeError(
                "The Groq API rate limit for this key has been reached"
                + (f"; it resets in about {wait.group(1).rstrip('.')}." if wait else ".")
                + " Already-analyzed videos still load from the cache."
            ) from exc
        except Exception as exc:
            logging.getLogger("tubemind").warning(
                "Mind map generation attempt %d/%d failed: %s", attempt, attempts, str(exc)[:200]
            )
            if attempt == attempts:
                raise RuntimeError(
                    "The AI model could not produce a valid mind map for this video after "
                    f"{attempts} attempts. Please try again."
                ) from exc
    artifacts_dict = parsed.model_dump()

    for ch in artifacts_dict["chapters"]:
        ch["timestamp_label"] = format_timestamp(ch["start_seconds"])

    sb = get_supabase()
    sb.table("videos").update({
        "mindmap": artifacts_dict["mindmap"],
        "chapters": artifacts_dict["chapters"],
    }).eq("video_id", video_id).execute()

    return artifacts_dict