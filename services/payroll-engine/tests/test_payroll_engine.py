from datetime import date
from decimal import Decimal
import time
from fastapi.testclient import TestClient
import pytest

from app.config import settings
from app.main import app
from app.services.calculator import payroll_calculator

client = TestClient(app)
HEADERS = {"X-Internal-Service-Token": settings.internal_service_secret}


@pytest.fixture(autouse=True)
def reset_cache():
    payroll_calculator.clear_cache()
    yield
    payroll_calculator.clear_cache()


def _sample_employee(
    employee_id: str = "emp-1",
    employee_code: str = "EMP-001",
    basic: str = "6000.00",
    overtime_hours: str = "0.00",
    unpaid_leave_days: str = "0.00",
    attendance_adjustment: str = "0.00",
):
    return {
        "employee_id": employee_id,
        "employee_code": employee_code,
        "basic_salary": basic,
        "components": [
            {
                "code": "HRA",
                "name": "House Rent Allowance",
                "component_type": "EARNING",
                "calculation_type": "PERCENTAGE_OF_BASIC",
                "percentage": "40.00",
            },
            {
                "code": "SPECIAL",
                "name": "Special Allowance",
                "component_type": "EARNING",
                "calculation_type": "FIXED",
                "amount": "800.00",
            },
            {
                "code": "HEALTH_INS",
                "name": "Health Insurance",
                "component_type": "DEDUCTION",
                "calculation_type": "FIXED",
                "amount": "200.00",
            },
            {
                "code": "RETIREMENT",
                "name": "Retirement Contribution",
                "component_type": "DEDUCTION",
                "calculation_type": "PERCENTAGE_OF_BASIC",
                "percentage": "5.00",
            },
        ],
        "overtime_hours": overtime_hours,
        "unpaid_leave_days": unpaid_leave_days,
        "attendance_adjustment": attendance_adjustment,
    }


def test_health_endpoint():
    res = client.get("/health")
    assert res.status_code == 200
    assert res.json()["status"] == "ok"


def test_internal_auth_required():
    res = client.post(
        "/api/v1/payroll/preview",
        json={"working_days": 22, "employee": _sample_employee()},
    )
    assert res.status_code == 401


def test_decimal_precision_and_rounding_half_up():
    # Basic = 5000.01, working_days = 22, standard_hours = 8 -> hourly = 5000.01 / 176 = 28.4091477...
    # Overtime 3.5 hrs @ 1.5x = 28.4091477 * 1.5 * 3.5 = 149.148025... -> ROUND_HALF_UP = 149.15
    # Unpaid leave 1 day = 5000.01 / 22 = 227.27318... -> 227.27
    payload = {
        "working_days": 22,
        "policy": {
            "rounding_precision": 2,
            "rounding_mode": "ROUND_HALF_UP",
            "overtime_multiplier": "1.50",
            "standard_hours_per_day": "8.00",
        },
        "employee": {
            "employee_id": "emp-dec",
            "employee_code": "EMP-DEC",
            "basic_salary": "5000.01",
            "components": [
                {
                    "code": "HRA",
                    "name": "HRA",
                    "component_type": "EARNING",
                    "calculation_type": "PERCENTAGE_OF_BASIC",
                    "percentage": "33.33",
                }
            ],
            "overtime_hours": "3.50",
            "unpaid_leave_days": "1.00",
            "attendance_adjustment": "0.00",
        },
    }
    res = client.post("/api/v1/payroll/preview", json=payload, headers=HEADERS)
    assert res.status_code == 200
    body = res.json()
    # 5000.01 * 0.3333 = 1666.503333 -> 1666.50
    assert body["total_allowances"] == "1666.50"
    assert body["overtime_pay"] == "149.15"
    assert body["gross_pay"] == "6815.66"
    assert body["unpaid_leave_deduction"] == "227.27"
    assert body["net_pay"] == "6588.39"
    # Verify exact decimal check without binary float artifacts
    assert Decimal(body["gross_pay"]) - Decimal(body["total_deductions"]) == Decimal(
        body["net_pay"]
    )


def test_rounding_modes_round_down_vs_half_up():
    base_payload = {
        "working_days": 20,
        "employee": {
            "employee_id": "emp-rnd",
            "employee_code": "EMP-RND",
            "basic_salary": "1000.05",
            "components": [
                {
                    "code": "BONUS",
                    "name": "Pct Bonus",
                    "component_type": "EARNING",
                    "calculation_type": "PERCENTAGE_OF_BASIC",
                    "percentage": "10.00",  # 100.005 exact midpoint
                }
            ],
        },
    }
    res_up = client.post(
        "/api/v1/payroll/preview",
        json={**base_payload, "policy": {"rounding_mode": "ROUND_HALF_UP"}},
        headers=HEADERS,
    )
    res_down = client.post(
        "/api/v1/payroll/preview",
        json={**base_payload, "policy": {"rounding_mode": "ROUND_DOWN"}},
        headers=HEADERS,
    )
    assert res_up.json()["total_allowances"] == "100.01"
    assert res_down.json()["total_allowances"] == "100.00"


def test_negative_inputs_rejected():
    payload = {
        "working_days": 22,
        "employee": _sample_employee(basic="-500.00"),
    }
    res = client.post("/api/v1/payroll/preview", json=payload, headers=HEADERS)
    assert res.status_code == 422


def test_missing_salary_components_still_calculates_basic_with_warning():
    payload = {
        "payroll_period_code": "2026-11",
        "idempotency_key": "run-missing-comp",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "working_days": 21,
        "employees": [
            {
                "employee_id": "emp-min",
                "employee_code": "EMP-MIN",
                "basic_salary": "4200.00",
                "components": [],
            }
        ],
    }
    val_res = client.post("/api/v1/payroll/validate", json=payload, headers=HEADERS)
    assert val_res.status_code == 200
    assert val_res.json()["valid"] is True
    assert any("no additional salary components" in w for w in val_res.json()["warnings"])

    calc_res = client.post("/api/v1/payroll/calculate", json=payload, headers=HEADERS)
    assert calc_res.status_code == 200
    assert calc_res.json()["total_net"] == "4200.00"


def test_overtime_and_unpaid_leave_and_attendance_adjustment():
    payload = {
        "payroll_period_code": "2026-11",
        "idempotency_key": "run-ot-ul",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "working_days": 20,
        "employees": [
            _sample_employee(
                basic="4000.00",
                overtime_hours="10.00",
                unpaid_leave_days="2.00",
                attendance_adjustment="150.00",
            )
        ],
    }
    # Basic = 4000, HRA = 1600, Special = 800, AttBonus = 150
    # Hourly = 4000 / (20*8) = 25.00; OT = 25 * 1.5 * 10 = 375.00
    # Gross = 4000 + 2400 + 375 + 150 = 6925.00
    # Daily rate = 4000 / 20 = 200.00; Unpaid leave = 400.00
    # Deductions = 200 (Health) + 200 (5% basic) + 400 (Unpaid) = 800.00
    # Net = 6925.00 - 800.00 = 6125.00
    res = client.post("/api/v1/payroll/calculate", json=payload, headers=HEADERS)
    assert res.status_code == 200
    item = res.json()["items"][0]
    assert item["overtime_pay"] == "375.00"
    assert item["gross_pay"] == "6925.00"
    assert item["unpaid_leave_deduction"] == "400.00"
    assert item["total_deductions"] == "800.00"
    assert item["net_pay"] == "6125.00"


def test_duplicate_requests_return_identical_hash_and_duplicate_employee_rejected():
    payload = {
        "payroll_period_code": "2026-11",
        "idempotency_key": "idem-key-001",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "working_days": 21,
        "employees": [_sample_employee()],
    }
    r1 = client.post("/api/v1/payroll/calculate", json=payload, headers=HEADERS)
    r2 = client.post("/api/v1/payroll/calculate", json=payload, headers=HEADERS)
    assert r1.status_code == 200
    assert r2.status_code == 200
    assert r1.json()["calculation_hash"] == r2.json()["calculation_hash"]

    dup_emp = {
        **payload,
        "idempotency_key": "idem-key-dup",
        "employees": [_sample_employee("emp-1", "EMP-001"), _sample_employee("emp-1", "EMP-001")],
    }
    r3 = client.post("/api/v1/payroll/calculate", json=dup_emp, headers=HEADERS)
    assert r3.status_code == 422


def test_leap_year_february_period_validation():
    leap_payload = {
        "payroll_period_code": "2024-02",
        "idempotency_key": "leap-feb-2024",
        "period_start": "2024-02-01",
        "period_end": "2024-02-29",
        "working_days": 21,
        "employees": [_sample_employee()],
    }
    res = client.post("/api/v1/payroll/validate", json=leap_payload, headers=HEADERS)
    assert res.status_code == 200
    assert res.json()["is_leap_year_february"] is True
    assert res.json()["period_calendar_days"] == 29


def test_invalid_payroll_configuration_rejected():
    bad_working_days = {
        "payroll_period_code": "2026-02",
        "idempotency_key": "bad-days",
        "period_start": "2026-02-01",
        "period_end": "2026-02-28",
        "working_days": 29,  # > 28 calendar days in Feb 2026
        "employees": [_sample_employee()],
    }
    res = client.post("/api/v1/payroll/validate", json=bad_working_days, headers=HEADERS)
    assert res.status_code == 422


def test_payroll_engine_performance_benchmark_500_employees():
    employees = [
        _sample_employee(
            employee_id=f"emp-{i}",
            employee_code=f"EMP-{i:04d}",
            basic=str(5000 + (i % 10) * 250),
            overtime_hours=str(i % 6),
            unpaid_leave_days=str(i % 2),
        )
        for i in range(500)
    ]
    payload = {
        "payroll_period_code": "2026-11",
        "idempotency_key": "bench-500",
        "period_start": "2026-11-01",
        "period_end": "2026-11-30",
        "working_days": 21,
        "employees": employees,
    }
    start = time.perf_counter()
    res = client.post("/api/v1/payroll/calculate", json=payload, headers=HEADERS)
    elapsed_ms = (time.perf_counter() - start) * 1000
    assert res.status_code == 200
    assert res.json()["employee_count"] == 500
    assert elapsed_ms < 2000, f"500-employee payroll took too long: {elapsed_ms:.2f}ms"
