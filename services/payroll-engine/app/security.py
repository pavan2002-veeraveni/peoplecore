import hashlib
import hmac
import time
from fastapi import Header, HTTPException, Request, status

from app.config import settings


async def verify_internal_service(
    request: Request,
    x_internal_service_token: str | None = Header(default=None),
    x_timestamp: str | None = Header(default=None),
    x_internal_signature: str | None = Header(default=None),
) -> None:
    """Verify internal Express -> FastAPI service credentials and HMAC request signature."""
    if not settings.require_internal_auth:
        return

    expected_secret = settings.internal_service_secret
    if not x_internal_service_token or not hmac.compare_digest(
        x_internal_service_token, expected_secret
    ):
        raise HTTPException(
            status_code=status.HTTP_401_UNAUTHORIZED,
            detail="Invalid or missing internal service token",
        )

    if x_timestamp and x_internal_signature:
        try:
            ts = int(x_timestamp)
        except ValueError as exc:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid internal signature timestamp",
            ) from exc

        if abs(int(time.time()) - ts) > settings.max_timestamp_skew_seconds:
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Internal service request timestamp expired",
            )

        body_bytes = await request.body()
        body_hash = hashlib.sha256(body_bytes).hexdigest()
        canonical = f"{x_timestamp}.{request.method.upper()}.{request.url.path}.{body_hash}"
        expected_sig = hmac.new(
            expected_secret.encode("utf-8"),
            canonical.encode("utf-8"),
            hashlib.sha256,
        ).hexdigest()

        if not hmac.compare_digest(x_internal_signature, expected_sig):
            raise HTTPException(
                status_code=status.HTTP_401_UNAUTHORIZED,
                detail="Invalid internal HMAC signature",
            )
