from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    groq_api_key: str
    supabase_url: str
    supabase_service_key: str

    # Google Gemini embeddings (free tier). Asked for 768 dims to match the pgvector column.
    gemini_api_key: str = ""
    embedding_model: str = "gemini-embedding-001"
    embedding_dimensions: int = 768

    # Ultra-low latency Groq models
    groq_fast_model: str = "openai/gpt-oss-20b"
    groq_main_model: str = "openai/gpt-oss-20b"

    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")


@lru_cache
def get_settings() -> Settings:
    return Settings()