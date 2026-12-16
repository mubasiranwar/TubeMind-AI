import json
from typing import TypedDict, Literal
from collections.abc import Generator
from pydantic import BaseModel, Field

from langchain_groq import ChatGroq
from langchain_core.messages import SystemMessage, HumanMessage, AIMessage, BaseMessage
from langgraph.graph import StateGraph, START, END
from langgraph.config import get_stream_writer

from app.config import get_settings
from app.schemas import ChatMessage
from app.services.vector_store import search_similar_chunks, get_cached_video


# --- 1. Graph State ---
class RAGGraphState(TypedDict):
    question: str
    standalone_query: str
    video_ids: list[str]
    history: list[BaseMessage]
    route: Literal["overview", "specific"]
    chunks: list[dict]
    retry_count: int
    context_text: str


# --- 2. Structured Outputs ---
class RouteDecision(BaseModel):
    route: Literal["overview", "specific"] = Field(
        description="Use 'overview' for broad summaries, main topics, or chapter outlines. "
                    "Use 'specific' for exact timestamps ('when did they talk about...'), facts, or examples."
    )
    standalone_query: str = Field(
        description="Self-contained search query resolving any pronouns from chat history."
    )


class GradeDecision(BaseModel):
    relevant: bool = Field(
        description="True if the transcript excerpts contain useful context to answer the question."
    )
    better_query: str = Field(
        default="",
        description="If relevant is False, provide a keyword-rich alternative query."
    )


def _get_fast_llm() -> ChatGroq:
    settings = get_settings()
    return ChatGroq(
        model=settings.groq_fast_model,
        api_key=settings.groq_api_key,
        temperature=0,
        streaming=False,
    )


def _get_main_llm(streaming: bool = True) -> ChatGroq:
    settings = get_settings()
    return ChatGroq(
        model=settings.groq_main_model,
        api_key=settings.groq_api_key,
        temperature=0.2,
        streaming=streaming,
    )


# --- 3. Graph Nodes ---
def route_query_node(state: RAGGraphState) -> dict:
    # Fast-path: skip router LLM call when there is no history and user asks a direct timestamp question
    q_lower = state["question"].lower()
    if not state.get("history") and any(k in q_lower for k in ("when ", "what time", "timestamp", "which minute")):
        return {
            "route": "specific",
            "standalone_query": state["question"],
            "retry_count": 0,
        }

    try:
        llm = _get_fast_llm().with_structured_output(RouteDecision, method="json_mode")
        recent_history = "\n".join(
            f"{m.type}: {m.content}" for m in state.get("history", [])[-4:]
        )
        prompt = (
            f"Recent conversation:\n{recent_history or 'None'}\n\n"
            f"Current question: {state['question']}\n\n"
            'Respond ONLY in valid JSON with two keys: '
            '"route" ("overview" for full summaries/chapters, or "specific" for specific facts/timestamps) '
            'and "standalone_query" (a self-contained search query).'
        )
        decision: RouteDecision = llm.invoke([HumanMessage(content=prompt)])
        return {
            "route": decision.route,
            "standalone_query": decision.standalone_query,
            "retry_count": 0,
        }
    except Exception:
        # Safe fallback so Groq JSON/tool-call errors never crash the SSE stream
        return {
            "route": "specific",
            "standalone_query": state["question"],
            "retry_count": 0,
        }


def fetch_overview_node(state: RAGGraphState) -> dict:
    writer = get_stream_writer()
    overview_blocks = []
    sources_payload = []

    for vid in state["video_ids"]:
        cached = get_cached_video(vid)
        if not cached:
            continue
        chapters = cached.get("chapters") or []
        mindmap = cached.get("mindmap") or {}

        chapter_lines = "\n".join(
            f"- [{ch['timestamp_label']}] {ch['title']}: {ch['key_takeaway']}"
            for ch in chapters
        )
        overview_blocks.append(
            f"Video: {cached.get('title', vid)}\n"
            f"Core Thesis: {mindmap.get('root_summary', '')}\n"
            f"Chapters:\n{chapter_lines}"
        )
        for ch in chapters[:5]:
            sources_payload.append({
                "video_id": vid,
                "timestamp_label": ch["timestamp_label"],
                "start_time": ch["start_seconds"],
                "similarity": 1.0,
            })

    writer({"type": "sources", "sources": sources_payload})
    return {"context_text": "\n\n".join(overview_blocks)}


def retrieve_chunks_node(state: RAGGraphState) -> dict:
    matches = search_similar_chunks(
        query=state["standalone_query"],
        video_ids=state["video_ids"],
        top_k=5,
    )
    return {"chunks": matches}


def grade_chunks_node(state: RAGGraphState) -> dict:
    matches = state.get("chunks", [])
    if matches and float(matches[0].get("similarity", 0)) >= 0.40:
        return {}

    if state.get("retry_count", 0) >= 1:
        return {}

    try:
        llm = _get_fast_llm().with_structured_output(GradeDecision, method="json_mode")
        preview = "\n".join(m["content"][:220] for m in matches[:3]) or "No chunks found."
        prompt = (
            f"Question: {state['standalone_query']}\n\n"
            f"Retrieved Excerpts:\n{preview}\n\n"
            'Respond ONLY in valid JSON with two keys: "relevant" (boolean) and "better_query" (string).'
        )
        grade: GradeDecision = llm.invoke([HumanMessage(content=prompt)])
        if not grade.relevant and grade.better_query:
            return {
                "standalone_query": grade.better_query,
                "retry_count": state.get("retry_count", 0) + 1,
            }
    except Exception:
        pass
    return {}


def prepare_chunk_context_node(state: RAGGraphState) -> dict:
    writer = get_stream_writer()
    matches = state.get("chunks", [])

    sources_payload = [
        {
            "video_id": m["video_id"],
            "timestamp_label": m["timestamp_label"],
            "start_time": m["start_time"],
            "similarity": round(float(m["similarity"]), 3),
        }
        for m in matches
    ]
    writer({"type": "sources", "sources": sources_payload})

    context_text = "\n\n".join(
        f"[Video: {m['video_id']} | Window starting {m['timestamp_label']} ({m['start_time']}s)]\n{m['content']}"
        for m in matches
    )
    return {"context_text": context_text}


SYSTEM_RAG_PROMPT = """You are TubeMind AI, an intelligent video research assistant.
Answer the user's question using ONLY the provided timestamped video context.

CRITICAL RULES:
1. Always cite exact timestamps in square brackets like [04:15] or [12:30] so the UI renders clickable jump links.
2. When asked "when did they talk about X?", state the exact [MM:SS] timestamp first, followed by a concise summary of what was said.
3. If the context does not contain the answer, say so clearly rather than guessing.
4. Format responses with clean bullet points and bold key terms."""


def generate_answer_node(state: RAGGraphState) -> dict:
    llm = _get_main_llm(streaming=True)
    messages = [SystemMessage(content=SYSTEM_RAG_PROMPT)]
    messages.extend(state.get("history", [])[-6:])
    messages.append(
        HumanMessage(
            content=f"Video Context:\n{state['context_text']}\n\nUser Question: {state['question']}"
        )
    )
    response = llm.invoke(messages)
    return {"history": [response]}


# --- 4. Conditional Edges & Graph Compilation ---
def route_after_classification(state: RAGGraphState) -> Literal["fetch_overview", "retrieve_chunks"]:
    return "fetch_overview" if state["route"] == "overview" else "retrieve_chunks"


def route_after_grading(state: RAGGraphState) -> Literal["retrieve_chunks", "prepare_chunk_context"]:
    if state.get("retry_count", 0) == 1 and state["standalone_query"] != state["question"]:
        return "retrieve_chunks"
    return "prepare_chunk_context"


def build_rag_graph():
    builder = StateGraph(RAGGraphState)

    builder.add_node("route_query", route_query_node)
    builder.add_node("fetch_overview", fetch_overview_node)
    builder.add_node("retrieve_chunks", retrieve_chunks_node)
    builder.add_node("grade_chunks", grade_chunks_node)
    builder.add_node("prepare_chunk_context", prepare_chunk_context_node)
    builder.add_node("generate_answer", generate_answer_node)

    builder.add_edge(START, "route_query")
    builder.add_conditional_edges("route_query", route_after_classification)
    builder.add_edge("fetch_overview", "generate_answer")
    builder.add_edge("retrieve_chunks", "grade_chunks")
    builder.add_conditional_edges("grade_chunks", route_after_grading)
    builder.add_edge("prepare_chunk_context", "generate_answer")
    builder.add_edge("generate_answer", END)

    return builder.compile()


rag_graph = build_rag_graph()


# --- 5. Crash-Proof SSE Streaming Entry Point ---
def stream_rag_answer(
    question: str,
    video_ids: list[str],
    history: list[ChatMessage] | None = None,
) -> Generator[str, None, None]:
    lc_history: list[BaseMessage] = []
    if history:
        for msg in history[-6:]:
            if msg.role == "user":
                lc_history.append(HumanMessage(content=msg.content))
            elif msg.role == "assistant":
                lc_history.append(AIMessage(content=msg.content))

    initial_state: RAGGraphState = {
        "question": question,
        "standalone_query": question,
        "video_ids": video_ids,
        "history": lc_history,
        "route": "specific",
        "chunks": [],
        "retry_count": 0,
        "context_text": "",
    }

    try:
        for event in rag_graph.stream(
            initial_state,
            stream_mode=["messages", "custom"],
            version="v2",
        ):
            event_type = event.get("type")
            data = event.get("data")

            if event_type == "custom" and isinstance(data, dict):
                yield f"data: {json.dumps(data)}\n\n"

            elif event_type == "messages":
                msg_chunk, metadata = data
                if metadata.get("langgraph_node") == "generate_answer" and msg_chunk.content:
                    yield f"data: {json.dumps({'type': 'token', 'content': msg_chunk.content})}\n\n"
    except Exception as exc:
        yield f"data: {json.dumps({'type': 'token', 'content': f'Backend error: {str(exc)}'})}\n\n"
    finally:
        yield f"data: {json.dumps({'type': 'done'})}\n\n"