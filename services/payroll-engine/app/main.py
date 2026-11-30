from fastapi import FastAPI

from app.api.v1.payroll import router as payroll_router
from app.config import settings

app = FastAPI(
    title=settings.app_name,
    version="1.0.0",
    description="Decimal-precision stateless payroll computation service for PeopleCore HRMS",
)

app.include_router(payroll_router)


@app.get("/health")
async def health() -> dict[str, str]:
    return {"status": "ok", "service": "payroll-engine"}
