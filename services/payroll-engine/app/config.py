from pydantic_settings import BaseSettings


class Settings(BaseSettings):
    app_name: str = "PeopleCore Payroll Engine"
    internal_service_secret: str = "peoplecore_internal_hmac_secret_32bytes_min"
    require_internal_auth: bool = True
    max_timestamp_skew_seconds: int = 300

    model_config = {"env_prefix": "", "case_sensitive": False}


settings = Settings()
