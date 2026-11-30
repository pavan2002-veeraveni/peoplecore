from datetime import date
from decimal import Decimal
from enum import Enum
from typing import Any
from pydantic import BaseModel, Field, field_validator, model_validator


class ComponentType(str, Enum):
    EARNING = "EARNING"
    DEDUCTION = "DEDUCTION"


class CalculationType(str, Enum):
    FIXED = "FIXED"
    PERCENTAGE_OF_BASIC = "PERCENTAGE_OF_BASIC"
    PERCENTAGE_OF_GROSS = "PERCENTAGE_OF_GROSS"


class RoundingStrategy(str, Enum):
    ROUND_HALF_UP = "ROUND_HALF_UP"
    ROUND_HALF_EVEN = "ROUND_HALF_EVEN"
    ROUND_DOWN = "ROUND_DOWN"
    ROUND_UP = "ROUND_UP"


class DailyRateBasis(str, Enum):
    BASIC_DIV_WORKING_DAYS = "BASIC_DIV_WORKING_DAYS"
    BASE_AND_ALLOWANCES_DIV_WORKING_DAYS = "BASE_AND_ALLOWANCES_DIV_WORKING_DAYS"


def _parse_non_negative_decimal(value: Any, field_name: str) -> Decimal:
    try:
        dec = Decimal(str(value))
    except Exception as exc:
        raise ValueError(f"{field_name} must be a valid decimal number") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite")
    if dec < Decimal("0"):
        raise ValueError(f"{field_name} cannot be negative")
    return dec


def _parse_signed_decimal(value: Any, field_name: str) -> Decimal:
    try:
        dec = Decimal(str(value))
    except Exception as exc:
        raise ValueError(f"{field_name} must be a valid decimal number") from exc
    if not dec.is_finite():
        raise ValueError(f"{field_name} must be finite")
    return dec


class SalaryComponentInput(BaseModel):
    code: str = Field(..., min_length=1, max_length=40)
    name: str = Field(..., min_length=1, max_length=120)
    component_type: ComponentType
    calculation_type: CalculationType
    amount: Decimal = Field(default=Decimal("0.00"))
    percentage: Decimal = Field(default=Decimal("0.00"))

    @field_validator("amount", "percentage", mode="before")
    @classmethod
    def validate_non_negative(cls, v: Any, info: Any) -> Decimal:
        return _parse_non_negative_decimal(v, info.field_name)

    @model_validator(mode="after")
    def validate_percentage_bounds(self) -> "SalaryComponentInput":
        if self.calculation_type != CalculationType.FIXED and self.percentage > Decimal("100"):
            raise ValueError(f"Percentage for {self.code} cannot exceed 100")
        return self


class PayrollPolicyConfig(BaseModel):
    rounding_precision: int = Field(default=2, ge=0, le=4)
    rounding_mode: RoundingStrategy = RoundingStrategy.ROUND_HALF_UP
    overtime_multiplier: Decimal = Field(default=Decimal("1.50"))
    standard_hours_per_day: Decimal = Field(default=Decimal("8.00"))
    daily_rate_basis: DailyRateBasis = DailyRateBasis.BASIC_DIV_WORKING_DAYS
    prorate_by_worked_days: bool = False
    allow_negative_net_pay: bool = False

    @field_validator("overtime_multiplier", "standard_hours_per_day", mode="before")
    @classmethod
    def validate_positive(cls, v: Any, info: Any) -> Decimal:
        dec = _parse_non_negative_decimal(v, info.field_name)
        if dec <= Decimal("0"):
            raise ValueError(f"{info.field_name} must be greater than zero")
        return dec


class EmployeePayrollInput(BaseModel):
    employee_id: str = Field(..., min_length=1)
    employee_code: str = Field(..., min_length=1)
    basic_salary: Decimal
    components: list[SalaryComponentInput] = Field(default_factory=list)
    overtime_hours: Decimal = Field(default=Decimal("0.00"))
    unpaid_leave_days: Decimal = Field(default=Decimal("0.00"))
    attendance_adjustment: Decimal = Field(default=Decimal("0.00"))
    present_days: Decimal | None = None

    @field_validator("basic_salary", "overtime_hours", "unpaid_leave_days", mode="before")
    @classmethod
    def validate_non_neg(cls, v: Any, info: Any) -> Decimal:
        return _parse_non_negative_decimal(v, info.field_name)

    @field_validator("attendance_adjustment", mode="before")
    @classmethod
    def validate_signed(cls, v: Any, info: Any) -> Decimal:
        return _parse_signed_decimal(v, info.field_name)

    @field_validator("present_days", mode="before")
    @classmethod
    def validate_present_days(cls, v: Any) -> Decimal | None:
        if v is None:
            return None
        return _parse_non_negative_decimal(v, "present_days")


class PayrollCalculationRequest(BaseModel):
    payroll_period_code: str = Field(..., min_length=1, max_length=40)
    idempotency_key: str = Field(..., min_length=1, max_length=128)
    period_start: date
    period_end: date
    working_days: int = Field(..., ge=1, le=31)
    currency: str = Field(default="USD", min_length=3, max_length=8)
    policy: PayrollPolicyConfig = Field(default_factory=PayrollPolicyConfig)
    employees: list[EmployeePayrollInput] = Field(..., min_length=1)

    @model_validator(mode="after")
    def validate_dates_and_uniqueness(self) -> "PayrollCalculationRequest":
        if self.period_end < self.period_start:
            raise ValueError("period_end cannot be earlier than period_start")
        period_calendar_days = (self.period_end - self.period_start).days + 1
        if self.working_days > period_calendar_days:
            raise ValueError(
                f"working_days ({self.working_days}) cannot exceed calendar days ({period_calendar_days})"
            )
        seen_ids: set[str] = set()
        for emp in self.employees:
            if emp.employee_id in seen_ids:
                raise ValueError(f"Duplicate employee_id in payload: {emp.employee_id}")
            if emp.unpaid_leave_days > Decimal(self.working_days):
                raise ValueError(
                    f"unpaid_leave_days ({emp.unpaid_leave_days}) exceeds working_days ({self.working_days}) for {emp.employee_code}"
                )
            seen_ids.add(emp.employee_id)
        return self


class PayrollPreviewRequest(BaseModel):
    working_days: int = Field(..., ge=1, le=31)
    currency: str = Field(default="USD", min_length=3, max_length=8)
    policy: PayrollPolicyConfig = Field(default_factory=PayrollPolicyConfig)
    employee: EmployeePayrollInput

    @model_validator(mode="after")
    def validate_unpaid(self) -> "PayrollPreviewRequest":
        if self.employee.unpaid_leave_days > Decimal(self.working_days):
            raise ValueError("unpaid_leave_days cannot exceed working_days")
        return self


class LineItemBreakdown(BaseModel):
    code: str
    name: str
    component_type: ComponentType
    amount: str


class EmployeePayrollBreakdown(BaseModel):
    employee_id: str
    employee_code: str
    basic_salary: str
    total_allowances: str
    overtime_pay: str
    attendance_bonus: str
    gross_pay: str
    unpaid_leave_deduction: str
    applicable_daily_rate: str
    hourly_rate: str
    attendance_deduction: str
    total_deductions: str
    net_pay: str
    earnings: list[LineItemBreakdown]
    deductions: list[LineItemBreakdown]
    warnings: list[str] = Field(default_factory=list)


class PayrollCalculationResponse(BaseModel):
    payroll_period_code: str
    idempotency_key: str
    currency: str
    working_days: int
    rounding_precision: int
    rounding_mode: RoundingStrategy
    employee_count: int
    total_gross: str
    total_deductions: str
    total_net: str
    calculation_hash: str
    items: list[EmployeePayrollBreakdown]


class PayrollValidationResponse(BaseModel):
    valid: bool
    errors: list[str]
    warnings: list[str]
    period_calendar_days: int
    is_leap_year_february: bool
