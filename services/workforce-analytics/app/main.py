from fastapi import FastAPI

from app.api.v1.analytics import router as analytics_router
from app.config import settings

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Read-only PostgreSQL view workforce analytics service for PeopleCore HRMS",
)

app.include_router(analytics_router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "workforce-analytics"}
