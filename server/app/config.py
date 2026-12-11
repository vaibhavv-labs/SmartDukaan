"""
KiranaMind AI — Application Configuration
Loads environment variables via pydantic-settings.
"""

from functools import lru_cache
from pydantic_settings import BaseSettings, SettingsConfigDict


class Settings(BaseSettings):
    # App
    app_name: str = "KiranaMind AI"
    app_env: str = "development"
    debug: bool = True

    # Database
    database_url: str = "sqlite:///./kiranamind.db"

    # JWT Auth
    jwt_secret_key: str = "kiranamind-dev-secret-key-2026"
    jwt_algorithm: str = "HS256"
    access_token_expire_minutes: int = 60
    refresh_token_expire_days: int = 7
    allow_demo_auth: bool = True
    initial_admin_username: str = ""
    initial_admin_email: str = ""
    initial_admin_password: str = ""

    # Mobile SMS OTP ('twilio', 'msg91', 'fast2sms', 'firebase', 'console' dev-only, or '' disabled)
    sms_otp_provider: str = ""
    firebase_project_id: str = ""
    otp_expiry_seconds: int = 300
    twilio_account_sid: str = ""
    twilio_auth_token: str = ""
    twilio_from_number: str = ""
    msg91_auth_key: str = ""
    msg91_template_id: str = ""
    fast2sms_api_key: str = ""

    # AI Provider: 'gemini' (default cloud/network) or 'ollama' (optional local VLM)
    ai_provider: str = "gemini"
    gemini_api_key: str = ""
    gemini_model: str = "gemini-2.5-flash"
    gemini_timeout_seconds: int = 30
    ollama_base_url: str = "http://127.0.0.1:11434"
    ollama_model: str = "qwen2.5vl:3b"
    ollama_timeout_seconds: int = 120
    max_upload_size_mb: int = 10

    # CORS
    cors_origins: str = "http://localhost:5173,http://127.0.0.1:5173,http://localhost:3000,http://127.0.0.1:3000"

    # Server
    host: str = "0.0.0.0"
    port: int = 8000

    model_config = SettingsConfigDict(
        env_file=".env",
        env_file_encoding="utf-8",
        extra="ignore",
    )

    @property
    def cors_origins_list(self) -> list[str]:
        return [origin.strip() for origin in self.cors_origins.split(",") if origin.strip()]

    def validate_for_startup(self) -> None:
        """Prevent accidental deployment with known development security settings."""
        if self.ai_provider.lower() not in {"gemini", "ollama"}:
            raise RuntimeError("AI_PROVIDER must be either 'gemini' or 'ollama'")
        if self.sms_otp_provider.lower() not in {"", "console", "twilio", "msg91", "fast2sms", "firebase"}:
            raise RuntimeError("SMS_OTP_PROVIDER must be empty, 'console', 'twilio', 'msg91', 'fast2sms', or 'firebase'")
        if self.app_env.lower() not in {"production", "prod"}:
            return

        issues = []
        if self.debug:
            issues.append("DEBUG must be false")
        if self.allow_demo_auth:
            issues.append("ALLOW_DEMO_AUTH must be false")
        if self.sms_otp_provider.lower() == "console":
            issues.append("SMS_OTP_PROVIDER=console is not allowed in production")
        if self.jwt_secret_key == "kiranamind-dev-secret-key-2026":
            issues.append("JWT_SECRET_KEY must be replaced")
        if "*" in self.cors_origins_list:
            issues.append("CORS_ORIGINS must not contain '*'")
        if issues:
            raise RuntimeError("Unsafe production configuration: " + "; ".join(issues))


@lru_cache
def get_settings() -> Settings:
    return Settings()
