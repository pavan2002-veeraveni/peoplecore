from fastapi import APIRouter, Depends

from app.schemas.payroll import (
    EmployeePayrollBreakdown,
    PayrollCalculationRequest,
    PayrollCalculationResponse,
    PayrollPreviewRequest,
    PayrollValidationResponse,
)
from app.security import verify_internal_service
from app.services.calculator import payroll_calculator

router = APIRouter(
    prefix="/api/v1/payroll",
    tags=["payroll"],
    dependencies=[Depends(verify_internal_service)],
)


@router.post("/calculate", response_model=PayrollCalculationResponse)
async def calculate_payroll(payload: PayrollCalculationRequest) -> PayrollCalculationResponse:
    return payroll_calculator.calculate_run(payload)


@router.post("/validate", response_model=PayrollValidationResponse)
async def validate_payroll(payload: PayrollCalculationRequest) -> PayrollValidationResponse:
    return payroll_calculator.validate(payload)


@router.post("/preview", response_model=EmployeePayrollBreakdown)
async def preview_payroll(payload: PayrollPreviewRequest) -> EmployeePayrollBreakdown:
    return payroll_calculator.preview(payload)
