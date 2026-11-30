from datetime import date
import time
from fastapi.testclient import TestClient

from app.config import settings
from app.main import app
from app.services.metrics import compute_metrics_from_records

client = TestClient(app)
HEADERS = {"X-Internal-Service-Token": settings.internal_service_secret}


def _synthetic_dataset():
    employees = [
        {
            "employee_id": "e1",
            "department_id": "dept-eng",
            "department_name": "Engineering",
            "employment_status": "ACTIVE",
            "employment_type": "FULL_TIME",
            "hire_date": date(2025, 1, 15),
            "termination_date": None,
        },
        {
            "employee_id": "e2",
            "department_id": "dept-eng",
            "department_name": "Engineering",
            "employment_status": "ACTIVE",
            "employment_type": "FULL_TIME",
            "hire_date": date(2026, 11, 2),
            "termination_date": None,
        },
        {
            "employee_id": "e3",
            "department_id": "dept-hr",
            "department_name": "Human Resources",
            "employment_status": "TERMINATED",
            "employment_type": "FULL_TIME",
            "hire_date": date(2024, 5, 1),
            "termination_date": date(2026, 11, 20),
        },
        {
            "employee_id": "e4",
            "department_id": "dept-fin",
            "department_name": "Finance & Payroll",
            "employment_status": "ON_LEAVE",
            "employment_type": "CONTRACT",
            "hire_date": date(2026, 11, 10),
            "termination_date": None,
        },
    ]
    attendance = [
        {"employee_id": "e1", "attendance_date": date(2026, 11, 18), "status": "PRESENT"},
        {"employee_id": "e2", "attendance_date": date(2026, 11, 18), "status": "LATE"},
        {"employee_id": "e4", "attendance_date": date(2026, 11, 18), "status": "ABSENT"},
        {"employee_id": "e1", "attendance_date": date(2026, 11, 19), "status": "PRESENT"},
    ]
    leave_rows = [
        {
            "employee_id": "e1",
            "leave_type_code": "CL",
            "leave_type_name": "Casual Leave",
            "allocated_days": 12.0,
            "carried_over_days": 2.0,
            "used_days": 4.0,
        },
        {
            "employee_id": "e2",
            "leave_type_code": "SL",
            "leave_type_name": "Sick Leave",
            "allocated_days": 10.0,
            "carried_over_days": 0.0,
            "used_days": 1.0,
        },
    ]
    return employees, attendance, leave_rows


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["service"] == "workforce-analytics"


def test_internal_auth_required():
    res = client.get(
        "/api/v1/analytics/workforce",
        params={"start_date": "2026-11-01", "end_date": "2026-11-30"},
    )
    assert res.status_code == 401


def test_invalid_date_range_rejected():
    res = client.get(
        "/api/v1/analytics/workforce",
        params={"start_date": "2026-11-30", "end_date": "2026-11-01"},
        headers=HEADERS,
    )
    assert res.status_code == 422


def test_compute_metrics_unit():
    employees, attendance, leave_rows = _synthetic_dataset()
    result = compute_metrics_from_records(
        employees=employees,
        attendance_rows=attendance,
        leave_rows=leave_rows,
        start_date=date(2026, 11, 1),
        end_date=date(2026, 11, 30),
    )
    assert result.total_headcount == 4
    assert result.active_employees == 3
    assert result.new_hires == 2
    assert result.terminations == 1
    assert result.attendance_rate_pct == 75.0
    assert result.absenteeism_rate_pct == 25.0
    assert result.leave_utilization_pct == round((5.0 / 24.0) * 100, 2)
    assert "total_headcount" in result.calculation_definitions


def test_department_filter_scopes_all_metrics():
    employees, attendance, leave_rows = _synthetic_dataset()
    result = compute_metrics_from_records(
        employees=employees,
        attendance_rows=attendance,
        leave_rows=leave_rows,
        start_date=date(2026, 11, 1),
        end_date=date(2026, 11, 30),
        department_id="dept-eng",
    )
    assert result.total_headcount == 2
    assert result.active_employees == 2
    assert result.new_hires == 1
    assert result.attendance_rate_pct == 100.0
    assert len(result.department_headcount) == 1
    assert result.department_headcount[0].department_name == "Engineering"


def test_api_endpoint_with_mocked_service(monkeypatch):
    employees, attendance, leave_rows = _synthetic_dataset()
    expected = compute_metrics_from_records(
        employees=employees,
        attendance_rows=attendance,
        leave_rows=leave_rows,
        start_date=date(2026, 11, 1),
        end_date=date(2026, 11, 30),
    )
    monkeypatch.setattr(
        "app.api.v1.analytics.analytics_service.fetch_from_readonly_views",
        lambda start_date, end_date, department_id=None: expected,
    )
    res = client.get(
        "/api/v1/analytics/workforce",
        params={"start_date": "2026-11-01", "end_date": "2026-11-30"},
        headers=HEADERS,
    )
    assert res.status_code == 200
    data = res.json()
    assert data["total_headcount"] == 4
    assert data["workforce_distribution"]["by_status"]["ACTIVE"] == 2


def test_analytics_aggregation_benchmark_1000_employees():
    employees = [
        {
            "employee_id": f"e-{i}",
            "department_id": f"dept-{i % 5}",
            "department_name": f"Department {i % 5}",
            "employment_status": "ACTIVE" if i % 15 != 0 else "TERMINATED",
            "employment_type": "FULL_TIME",
            "hire_date": date(2026, (i % 11) + 1, (i % 27) + 1),
            "termination_date": date(2026, 11, 15) if i % 15 == 0 else None,
        }
        for i in range(1000)
    ]
    attendance = [
        {
            "employee_id": f"e-{i}",
            "attendance_date": date(2026, 11, (i % 20) + 1),
            "status": "ABSENT" if i % 20 == 0 else "PRESENT",
        }
        for i in range(1000)
    ]
    start = time.perf_counter()
    res = compute_metrics_from_records(
        employees=employees,
        attendance_rows=attendance,
        leave_rows=[],
        start_date=date(2026, 1, 1),
        end_date=date(2026, 11, 30),
    )
    elapsed_ms = (time.perf_counter() - start) * 1000
    assert res.total_headcount == 1000
    assert elapsed_ms < 250, f"Analytics aggregation exceeded 250ms: {elapsed_ms:.2f}ms"
