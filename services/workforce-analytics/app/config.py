from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "PeopleCore Workforce Analytics"
    analytics_database_url: str | None = None
    database_url: str | None = None
    internal_service_secret: str = "peoplecore_internal_hmac_secret_32bytes_min"
    require_internal_auth: bool = True

    @property
    def effective_database_url(self) -> str:
        return (
            self.analytics_database_url
            or self.database_url
            or "postgresql://peoplecore_readonly:peoplecore_local_ro_pw_2026@127.0.0.1:5434/peoplecore"
        )

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
