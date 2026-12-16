"""Re-embed every stored transcript chunk with the current embedding model.

Run this after changing `embedding_model`: vectors from different models can't be
compared, so chat search on older videos breaks until their chunks are re-embedded.
The text is already stored in Supabase, so no transcripts are re-fetched.

Usage (from the backend folder):
    venv\\Scripts\\python.exe -m scripts.reembed_chunks
"""
from app.services.vector_store import embed_texts, get_supabase

PAGE = 500


def main() -> None:
    sb = get_supabase()
    rows, start = [], 0
    while True:
        page = (
            sb.table("video_chunks")
            .select("id, content")
            .order("id")
            .range(start, start + PAGE - 1)
            .execute()
            .data
        )
        rows.extend(page)
        if len(page) < PAGE:
            break
        start += PAGE

    print(f"Re-embedding {len(rows)} chunks...")
    vectors = embed_texts([r["content"] for r in rows])
    for i, (row, vec) in enumerate(zip(rows, vectors), 1):
        sb.table("video_chunks").update({"embedding": vec}).eq("id", row["id"]).execute()
        if i % 50 == 0 or i == len(rows):
            print(f"  {i}/{len(rows)} updated")
    print("Done.")


if __name__ == "__main__":
    main()
