from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "PeopleCore Workforce Analytics"
    analytics_database_url: str = (
        "postgresql://peoplecore_readonly:peoplecore_local_ro_pw_2026@127.0.0.1:5434/peoplecore"
    )
    internal_service_secret: str = "peoplecore_internal_hmac_secret_32bytes_min"
    require_internal_auth: bool = True

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
