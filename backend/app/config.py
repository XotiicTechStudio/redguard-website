"""Settings. Every secret comes from the environment and is validated at startup."""
from __future__ import annotations

from functools import cached_property
from pathlib import Path
from urllib.parse import urlsplit

from pydantic import Field, SecretStr, field_validator, model_validator
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    model_config = SettingsConfigDict(env_file=".env", extra="ignore")

    database_url: SecretStr
    discord_client_id: str = Field(pattern=r"^\d{15,21}$")
    discord_client_secret: SecretStr
    discord_oauth_redirect_uri: str
    owner_user_id: int = Field(gt=10_000)
    session_secret: SecretStr
    bot_service_secret: SecretStr
    # Empty = the bot dials in over a signed WebSocket (works on every Discloud plan).
    # Set = commands are sent to this HTTPS address (needs a Discloud TYPE=site app).
    bot_service_url: str = ""

    # The one server where the bot accepts ! commands. 0 turns them off.
    home_server_id: int = 1582722018103525489

    environment: str = Field(default="production", pattern="^(production|development)$")
    require_discord_2fa: bool = False
    # Forgot your own password? Set this to true, restart once, sign in, choose a new one, then remove it again.
    reset_owner_password: bool = False
    session_hours: int = Field(default=12, ge=1, le=168)
    session_idle_minutes: int = Field(default=120, ge=5, le=1440)
    security_log_days: int = Field(default=14, ge=1, le=30)
    # Header the hosting proxy sets itself. Empty = use the socket address.
    client_ip_header: str = ""
    static_dir: Path = Path(__file__).resolve().parents[2] / "frontend" / "dist"

    # Overridable only in development, for the local Discord simulator.
    discord_api_base: str = "https://discord.com/api/v10"
    discord_authorize_url: str = "https://discord.com/oauth2/authorize"

    @field_validator("session_secret", "bot_service_secret")
    @classmethod
    def _long_enough(cls, value: SecretStr) -> SecretStr:
        if len(value.get_secret_value()) < 32:
            raise ValueError("must be at least 32 characters")
        return value

    @model_validator(mode="after")
    def _production_rules(self) -> "Settings":
        if self.environment == "production":
            if not self.discord_oauth_redirect_uri.startswith("https://"):
                raise ValueError("DISCORD_OAUTH_REDIRECT_URI must use https in production")
            if self.bot_service_url and not self.bot_service_url.startswith("https://"):
                raise ValueError("BOT_SERVICE_URL must use https in production")
            if not self.discord_api_base.startswith("https://discord.com/"):
                raise ValueError("DISCORD_API_BASE can only be changed in development")
            if not self.discord_authorize_url.startswith("https://discord.com/"):
                raise ValueError("DISCORD_AUTHORIZE_URL can only be changed in development")
        if self.session_secret.get_secret_value() == self.bot_service_secret.get_secret_value():
            raise ValueError("SESSION_SECRET and BOT_SERVICE_SECRET must be different")
        return self

    @cached_property
    def origin(self) -> str:
        parts = urlsplit(self.discord_oauth_redirect_uri)
        return f"{parts.scheme}://{parts.netloc}"

    @property
    def secure_cookies(self) -> bool:
        return self.origin.startswith("https://")

    @property
    def bot_secret(self) -> str:
        return self.bot_service_secret.get_secret_value()
