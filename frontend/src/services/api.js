// API wrappers for ingestion, workspace data, and streaming chat.
const API_BASE = "http://127.0.0.1:8000/api";

export async function ingestVideo(url, forceRefresh = false) {
  const res = await fetch(`${API_BASE}/ingest`, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ url, force_refresh: forceRefresh }),
  });

  if (!res.ok) {
    const err = await res.json().catch(() => ({}));
    const detail = typeof err.detail === "string" ? err.detail : null;
    throw new Error(
      detail ||
        (res.status >= 500
          ? `The server hit an error while analyzing this video (HTTP ${res.status}). Check the backend terminal for details.`
          : `Couldn't analyze this video (HTTP ${res.status}).`)
    );
  }
  return res.json();
}

export async function streamChat({ videoIds, question, history, onSources, onToken, onDone, signal }) {
  const res = await fetch(`${API_BASE}/chat`, {
    method: "POST",
    signal,
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({
      video_ids: videoIds,
      question,
      history,
    }),
  });

  if (!res.ok) {
    throw new Error("Chat request failed");
  }

  const reader = res.body.getReader();
  const decoder = new TextDecoder("utf-8");
  let buffer = "";

  while (true) {
    const { done, value } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const lines = buffer.split("\n\n");
    buffer = lines.pop() || "";

    for (const line of lines) {
      if (!line.startsWith("data: ")) continue;
      const payload = JSON.parse(line.slice(6));

      if (payload.type === "sources" && onSources) {
        onSources(payload.sources);
      } else if (payload.type === "token" && onToken) {
        onToken(payload.content);
      } else if (payload.type === "done" && onDone) {
        onDone();
      }
    }
  }
}