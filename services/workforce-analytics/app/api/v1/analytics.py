from datetime import date
from fastapi import APIRouter, Depends, HTTPException, Query, status

from app.schemas.analytics import AnalyticsQueryFilter, WorkforceAnalyticsResponse
from app.security import verify_internal_service
from app.services.metrics import analytics_service

router = APIRouter(
    prefix="/api/v1/analytics",
    tags=["analytics"],
    dependencies=[Depends(verify_internal_service)],
)


@router.get("/workforce", response_model=WorkforceAnalyticsResponse)
async def get_workforce_analytics(
    start_date: date = Query(...),
    end_date: date = Query(...),
    department_id: str | None = Query(default=None),
) -> WorkforceAnalyticsResponse:
    try:
        filt = AnalyticsQueryFilter(
            start_date=start_date,
            end_date=end_date,
            department_id=department_id,
        )
    except ValueError as exc:
        raise HTTPException(
            status_code=status.HTTP_422_UNPROCESSABLE_ENTITY,
            detail=str(exc),
        ) from exc

    return analytics_service.fetch_from_readonly_views(
        start_date=filt.start_date,
        end_date=filt.end_date,
        department_id=filt.department_id,
    )
