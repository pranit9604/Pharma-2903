from functools import lru_cache

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    app_name: str = "Clinical Trial & Drug Supply Chain API"
    database_url: str = "postgresql+asyncpg://pharma_app:change_me_app@localhost:5432/pharma_ctms"
    cors_origins: list[str] = ["http://localhost:5173"]
    sql_echo: bool = False

    # --- auth ---
    jwt_secret: str = "dev-only-insecure-secret-change-me"
    jwt_algorithm: str = "HS256"
    access_token_minutes: int = 480          # one clinical shift
    max_failed_logins: int = 5
    lockout_minutes: int = 15
    db_pool_size: int = 5
    db_max_overflow: int = 10


@lru_cache
def get_settings() -> Settings:
    return Settings()
