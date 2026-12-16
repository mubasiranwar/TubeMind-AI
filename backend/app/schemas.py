"""Pydantic request and response schemas."""
from pydantic import BaseModel, Field


class IngestRequest(BaseModel):
    url: str = Field(..., description="YouTube video URL or 11-character video ID")
    title: str | None = Field(default=None, description="Optional custom video title")
    force_refresh: bool = Field(default=False, description="Re-fetch and regenerate mind map if true")


class LeafTopic(BaseModel):
    id: str
    label: str = Field(..., description="Short 2-5 word concept label")
    timestamp_seconds: int = Field(..., description="Exact second in the video where this is discussed")
    summary: str = Field(..., description="1-sentence explanation grounded in the video")


class BranchNode(BaseModel):
    id: str
    label: str = Field(..., description="Major section or theme (2-5 words)")
    timestamp_seconds: int
    summary: str
    children: list[LeafTopic] = Field(default_factory=list)


class VideoMindMap(BaseModel):
    root_label: str = Field(..., description="Core thesis or main title of the video")
    root_summary: str
    branches: list[BranchNode]


class SmartChapter(BaseModel):
    title: str
    start_seconds: int
    timestamp_label: str
    key_takeaway: str


class VideoWorkspaceArtifacts(BaseModel):
    mindmap: VideoMindMap
    chapters: list[SmartChapter]


class ChatMessage(BaseModel):
    role: str  # "user" or "assistant"
    content: str


class ChatRequest(BaseModel):
    video_ids: list[str] = Field(..., min_length=1, description="One or more indexed YouTube video IDs")
    question: str = Field(..., min_length=1)
    history: list[ChatMessage] = Field(default_factory=list)