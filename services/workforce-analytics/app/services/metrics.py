from collections import defaultdict
from datetime import date
from typing import Any
from sqlalchemy import create_engine, text
from sqlalchemy.engine import Engine

from app.config import settings
from app.schemas.analytics import (
    AttendanceTrendPoint,
    DepartmentCount,
    LeaveUtilizationItem,
    MonthlyTrendPoint,
    WorkforceAnalyticsResponse,
)

CALCULATION_DEFINITIONS = {
    "total_headcount": "Count of employees hired on or before end_date and not soft-deleted (matching optional department filter).",
    "active_employees": "Employees whose employment_status is in ('ACTIVE', 'ON_LEAVE', 'ONBOARDING', 'NOTICE_PERIOD') as of end_date.",
    "new_hires": "Employees with hire_date between start_date and end_date (inclusive).",
    "attrition_rate_pct": "(terminations_in_range / average_headcount) * 100, rounded to 2 decimals.",
    "attendance_rate_pct": "(present_or_late_or_regularized_records / total_attendance_records) * 100.",
    "absenteeism_rate_pct": "(absent_records / total_attendance_records) * 100.",
    "leave_utilization_pct": "(total_used_leave_days / total_allocated_plus_carried_days) * 100.",
}


def compute_metrics_from_records(
    employees: list[dict[str, Any]],
    attendance_rows: list[dict[str, Any]],
    leave_rows: list[dict[str, Any]],
    start_date: date,
    end_date: date,
    department_id: str | None = None,
    data_source: str = "postgresql_readonly_views",
) -> WorkforceAnalyticsResponse:
    filtered_emps = [
        e
        for e in employees
        if (department_id is None or str(e.get("department_id")) == department_id)
        and e["hire_date"] <= end_date
    ]

    total_headcount = len(
        [e for e in filtered_emps if e["employment_status"] != "TERMINATED" or (e.get("termination_date") and e["termination_date"] >= start_date)]
    )
    active_employees = len(
        [e for e in filtered_emps if e["employment_status"] != "TERMINATED"]
    )
    new_hires = len(
        [e for e in filtered_emps if start_date <= e["hire_date"] <= end_date]
    )
    terminations = len(
        [
            e
            for e in filtered_emps
            if e.get("termination_date") is not None
            and start_date <= e["termination_date"] <= end_date
        ]
    )
    avg_headcount = max((total_headcount + active_employees) / 2, 1)
    attrition_rate_pct = round((terminations / avg_headcount) * 100, 2)

    # Department breakdown & workforce distribution
    dept_map: dict[str, dict[str, Any]] = {}
    by_status: dict[str, int] = defaultdict(int)
    by_type: dict[str, int] = defaultdict(int)
    for e in filtered_emps:
        by_status[str(e["employment_status"])] += 1
        by_type[str(e.get("employment_type", "FULL_TIME"))] += 1
        d_id = str(e.get("department_id") or "unassigned")
        d_name = str(e.get("department_name") or "Unassigned")
        if d_id not in dept_map:
            dept_map[d_id] = {"department_id": d_id, "department_name": d_name, "headcount": 0, "active_count": 0}
        dept_map[d_id]["headcount"] += 1
        if e["employment_status"] != "TERMINATED":
            dept_map[d_id]["active_count"] += 1

    department_headcount = [
        DepartmentCount(**v) for v in sorted(dept_map.values(), key=lambda x: x["headcount"], reverse=True)
    ]

    # Monthly hiring & attrition trend
    month_buckets: dict[str, dict[str, int]] = defaultdict(lambda: {"hires": 0, "terminations": 0})
    for e in filtered_emps:
        if start_date <= e["hire_date"] <= end_date:
            month_buckets[e["hire_date"].strftime("%Y-%m")]["hires"] += 1
        if e.get("termination_date") and start_date <= e["termination_date"] <= end_date:
            month_buckets[e["termination_date"].strftime("%Y-%m")]["terminations"] += 1

    hiring_trends = [
        MonthlyTrendPoint(
            month=m,
            hires=vals["hires"],
            terminations=vals["terminations"],
            attrition_rate_pct=round((vals["terminations"] / max(active_employees, 1)) * 100, 2),
        )
        for m, vals in sorted(month_buckets.items())
    ]

    # Attendance trends
    emp_ids = {str(e["employee_id"]) for e in filtered_emps}
    filtered_att = [
        a
        for a in attendance_rows
        if str(a["employee_id"]) in emp_ids
        and start_date <= a["attendance_date"] <= end_date
    ]
    att_by_day: dict[str, dict[str, int]] = defaultdict(
        lambda: {"present": 0, "late": 0, "absent": 0, "on_leave": 0, "total": 0}
    )
    total_att_records = len(filtered_att)
    total_present_like = 0
    total_absent = 0

    for a in filtered_att:
        day_str = a["attendance_date"].isoformat()
        st = str(a["status"])
        att_by_day[day_str]["total"] += 1
        if st in ("PRESENT", "REGULARIZED", "HALF_DAY"):
            att_by_day[day_str]["present"] += 1
            total_present_like += 1
        elif st == "LATE":
            att_by_day[day_str]["late"] += 1
            total_present_like += 1
        elif st == "ABSENT":
            att_by_day[day_str]["absent"] += 1
            total_absent += 1
        elif st == "ON_LEAVE":
            att_by_day[day_str]["on_leave"] += 1

    attendance_trends = [
        AttendanceTrendPoint(
            date=d,
            present_count=v["present"],
            late_count=v["late"],
            absent_count=v["absent"],
            on_leave_count=v["on_leave"],
            attendance_rate_pct=round(((v["present"] + v["late"]) / max(v["total"], 1)) * 100, 2),
        )
        for d, v in sorted(att_by_day.items())
    ]

    attendance_rate_pct = (
        round((total_present_like / total_att_records) * 100, 2) if total_att_records > 0 else 0.0
    )
    absenteeism_rate_pct = (
        round((total_absent / total_att_records) * 100, 2) if total_att_records > 0 else 0.0
    )

    # Leave utilization
    leave_buckets: dict[str, dict[str, Any]] = {}
    total_alloc = 0.0
    total_used = 0.0
    for l in leave_rows:
        if str(l["employee_id"]) not in emp_ids:
            continue
        code = str(l["leave_type_code"])
        if code not in leave_buckets:
            leave_buckets[code] = {
                "leave_type_code": code,
                "leave_type_name": str(l["leave_type_name"]),
                "allocated_days": 0.0,
                "used_days": 0.0,
            }
        alloc = float(l["allocated_days"]) + float(l.get("carried_over_days", 0.0))
        used = float(l["used_days"])
        leave_buckets[code]["allocated_days"] += alloc
        leave_buckets[code]["used_days"] += used
        total_alloc += alloc
        total_used += used

    leave_utilization = [
        LeaveUtilizationItem(
            leave_type_code=v["leave_type_code"],
            leave_type_name=v["leave_type_name"],
            allocated_days=round(v["allocated_days"], 2),
            used_days=round(v["used_days"], 2),
            utilization_pct=round((v["used_days"] / v["allocated_days"]) * 100, 2)
            if v["allocated_days"] > 0
            else 0.0,
        )
        for v in sorted(leave_buckets.values(), key=lambda x: x["leave_type_code"])
    ]
    leave_utilization_pct = round((total_used / total_alloc) * 100, 2) if total_alloc > 0 else 0.0

    return WorkforceAnalyticsResponse(
        start_date=start_date,
        end_date=end_date,
        department_id=department_id,
        data_source=data_source,
        total_headcount=total_headcount,
        active_employees=active_employees,
        new_hires=new_hires,
        terminations=terminations,
        attrition_rate_pct=attrition_rate_pct,
        attendance_rate_pct=attendance_rate_pct,
        absenteeism_rate_pct=absenteeism_rate_pct,
        leave_utilization_pct=leave_utilization_pct,
        department_headcount=department_headcount,
        hiring_and_attrition_trends=hiring_trends,
        attendance_trends=attendance_trends,
        leave_utilization=leave_utilization,
        workforce_distribution={
            "by_status": dict(by_status),
            "by_employment_type": dict(by_type),
        },
        calculation_definitions=CALCULATION_DEFINITIONS,
    )


class WorkforceAnalyticsService:
    def __init__(self) -> None:
        self._engine: Engine | None = None

    def _get_engine(self) -> Engine:
        if self._engine is None:
            db_url = settings.analytics_database_url
            if db_url.startswith("postgresql://"):
                db_url = db_url.replace("postgresql://", "postgresql+psycopg://", 1)
            self._engine = create_engine(
                db_url,
                pool_pre_ping=True,
                pool_size=5,
                max_overflow=5,
            )
        return self._engine

    def fetch_from_readonly_views(
        self, start_date: date, end_date: date, department_id: str | None = None
    ) -> WorkforceAnalyticsResponse:
        engine = self._get_engine()
        with engine.connect() as conn:
            emp_rows = [
                dict(row._mapping)
                for row in conn.execute(
                    text("SELECT * FROM vw_analytics_headcount")
                ).fetchall()
            ]
            att_rows = [
                dict(row._mapping)
                for row in conn.execute(
                    text(
                        """
                        SELECT * FROM vw_analytics_attendance_daily
                        WHERE attendance_date BETWEEN :start_date AND :end_date
                        """
                    ),
                    {"start_date": start_date, "end_date": end_date},
                ).fetchall()
            ]
            leave_rows = [
                dict(row._mapping)
                for row in conn.execute(
                    text(
                        """
                        SELECT * FROM vw_analytics_leave_utilization
                        WHERE year = :year
                        """
                    ),
                    {"year": end_date.year},
                ).fetchall()
            ]

        return compute_metrics_from_records(
            employees=emp_rows,
            attendance_rows=att_rows,
            leave_rows=leave_rows,
            start_date=start_date,
            end_date=end_date,
            department_id=department_id,
            data_source="postgresql_readonly_views",
        )


analytics_service = WorkforceAnalyticsService()
