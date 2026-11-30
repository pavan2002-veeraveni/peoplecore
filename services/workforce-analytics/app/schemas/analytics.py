from datetime import date
from pydantic import BaseModel, Field, model_validator


class AnalyticsQueryFilter(BaseModel):
    start_date: date
    end_date: date
    department_id: str | None = None

    @model_validator(mode="after")
    def validate_range(self) -> "AnalyticsQueryFilter":
        if self.end_date < self.start_date:
            raise ValueError("end_date must be greater than or equal to start_date")
        return self


class DepartmentCount(BaseModel):
    department_id: str
    department_name: str
    headcount: int
    active_count: int


class MonthlyTrendPoint(BaseModel):
    month: str
    hires: int
    terminations: int
    attrition_rate_pct: float


class AttendanceTrendPoint(BaseModel):
    date: str
    present_count: int
    late_count: int
    absent_count: int
    on_leave_count: int
    attendance_rate_pct: float


class LeaveUtilizationItem(BaseModel):
    leave_type_code: str
    leave_type_name: str
    allocated_days: float
    used_days: float
    utilization_pct: float


class WorkforceAnalyticsResponse(BaseModel):
    start_date: date
    end_date: date
    department_id: str | None = None
    data_source: str
    total_headcount: int
    active_employees: int
    new_hires: int
    terminations: int
    attrition_rate_pct: float
    attendance_rate_pct: float
    absenteeism_rate_pct: float
    leave_utilization_pct: float
    department_headcount: list[DepartmentCount]
    hiring_and_attrition_trends: list[MonthlyTrendPoint]
    attendance_trends: list[AttendanceTrendPoint]
    leave_utilization: list[LeaveUtilizationItem]
    workforce_distribution: dict[str, dict[str, int]]
    calculation_definitions: dict[str, str] = Field(default_factory=dict)
