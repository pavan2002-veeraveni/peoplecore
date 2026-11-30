import hmac
from fastapi import Header, HTTPException, status

from app.config import settings


async def verify_internal_service(
    x_internal_service_token: str | None = Header(default=None),
) -> None:
    if not settings.require_internal_auth:
        return
    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token, settings.internal_service_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token",
        )
