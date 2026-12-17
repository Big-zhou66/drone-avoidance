"""Application settings loaded from environment / .env"""

from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", env_file_encoding="utf-8", extra="ignore")

    APP_NAME: str = "drone-avoidance"
    APP_ENV: str = "dev"
    LOG_LEVEL: str = "INFO"
    SECRET_KEY: str = "dev-secret-change-me"

    DB_HOST: str = "localhost"
    DB_PORT: int = 3306
    DB_NAME: str = "drone_avoidance"
    DB_USER: str = "drone"
    DB_PASSWORD: str = "dronepass"

    REDIS_HOST: str = "localhost"
    REDIS_PORT: int = 6379
    REDIS_DB: int = 0

    @property
    def database_url(self) -> str:
        return (
            f"mysql+pymysql://{self.DB_USER}:{self.DB_PASSWORD}"
            f"@{self.DB_HOST}:{self.DB_PORT}/{self.DB_NAME}?charset=utf8mb4"
        )

    @property
    def redis_url(self) -> str:
        return f"redis://{self.REDIS_HOST}:{self.REDIS_PORT}/{self.REDIS_DB}"


settings = Settings()