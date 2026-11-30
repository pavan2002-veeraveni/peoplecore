import calendar
from decimal import (
    Decimal,
    ROUND_DOWN,
    ROUND_HALF_EVEN,
    ROUND_HALF_UP,
    ROUND_UP,
)
import hashlib
import json
from typing import Dict

from app.schemas.payroll import (
    CalculationType,
    ComponentType,
    DailyRateBasis,
    EmployeePayrollBreakdown,
    EmployeePayrollInput,
    LineItemBreakdown,
    PayrollCalculationRequest,
    PayrollCalculationResponse,
    PayrollPolicyConfig,
    PayrollPreviewRequest,
    PayrollValidationResponse,
    RoundingStrategy,
)

_ROUNDING_MAP = {
    RoundingStrategy.ROUND_HALF_UP: ROUND_HALF_UP,
    RoundingStrategy.ROUND_HALF_EVEN: ROUND_HALF_EVEN,
    RoundingStrategy.ROUND_DOWN: ROUND_DOWN,
    RoundingStrategy.ROUND_UP: ROUND_UP,
}


def quantize_money(value: Decimal, precision: int, strategy: RoundingStrategy) -> Decimal:
    """Round a Decimal strictly according to configured precision and strategy."""
    if precision == 0:
        quantum = Decimal("1")
    else:
        quantum = Decimal("1." + ("0" * precision))
    return value.quantize(quantum, rounding=_ROUNDING_MAP[strategy])


def format_money(value: Decimal, precision: int) -> str:
    return f"{value:.{precision}f}"


class PayrollCalculatorService:
    """Deterministic Decimal payroll computation service.

    In-memory idempotency cache stores completed calculation responses by
    (payroll_period_code, idempotency_key) to ensure duplicate calls never produce
    divergent outputs within the service process.
    """

    def __init__(self) -> None:
        self._idempotency_cache: Dict[tuple[str, str, str], PayrollCalculationResponse] = {}

    def clear_cache(self) -> None:
        self._idempotency_cache.clear()

    def calculate_employee(
        self,
        emp: EmployeePayrollInput,
        working_days: int,
        policy: PayrollPolicyConfig,
    ) -> EmployeePayrollBreakdown:
        p = policy.rounding_precision
        r = policy.rounding_mode

        basic = quantize_money(emp.basic_salary, p, r)
        earnings: list[LineItemBreakdown] = [
            LineItemBreakdown(
                code="BASIC",
                name="Basic Salary",
                component_type=ComponentType.EARNING,
                amount=format_money(basic, p),
            )
        ]
        deductions: list[LineItemBreakdown] = []
        warnings: list[str] = []

        # 1. Calculate configurable allowances (FIXED or % of BASIC first)
        total_allowances = Decimal("0")
        gross_dependent_earnings = []
        for comp in emp.components:
            if comp.component_type != ComponentType.EARNING:
                continue
            if comp.calculation_type == CalculationType.FIXED:
                amt = quantize_money(comp.amount, p, r)
                total_allowances += amt
                earnings.append(
                    LineItemBreakdown(
                        code=comp.code,
                        name=comp.name,
                        component_type=ComponentType.EARNING,
                        amount=format_money(amt, p),
                    )
                )
            elif comp.calculation_type == CalculationType.PERCENTAGE_OF_BASIC:
                amt = quantize_money(basic * (comp.percentage / Decimal("100")), p, r)
                total_allowances += amt
                earnings.append(
                    LineItemBreakdown(
                        code=comp.code,
                        name=comp.name,
                        component_type=ComponentType.EARNING,
                        amount=format_money(amt, p),
                    )
                )
            else:
                gross_dependent_earnings.append(comp)

        # 2. Overtime pay = hourly_rate * overtime_multiplier * overtime_hours
        working_days_dec = Decimal(working_days)
        total_standard_hours = working_days_dec * policy.standard_hours_per_day
        hourly_rate_raw = basic / total_standard_hours
        hourly_rate = quantize_money(hourly_rate_raw, 4, r)
        overtime_pay = quantize_money(
            hourly_rate_raw * policy.overtime_multiplier * emp.overtime_hours,
            p,
            r,
        )
        if overtime_pay > Decimal("0"):
            earnings.append(
                LineItemBreakdown(
                    code="OT_PAY",
                    name="Overtime Pay",
                    component_type=ComponentType.EARNING,
                    amount=format_money(overtime_pay, p),
                )
            )

        # 3. Positive attendance adjustment increases gross; negative adds to deductions
        attendance_bonus = Decimal("0")
        attendance_deduction = Decimal("0")
        if emp.attendance_adjustment > Decimal("0"):
            attendance_bonus = quantize_money(emp.attendance_adjustment, p, r)
            earnings.append(
                LineItemBreakdown(
                    code="ATT_ADJ_CR",
                    name="Attendance Adjustment Credit",
                    component_type=ComponentType.EARNING,
                    amount=format_money(attendance_bonus, p),
                )
            )
        elif emp.attendance_adjustment < Decimal("0"):
            attendance_deduction = quantize_money(abs(emp.attendance_adjustment), p, r)
            deductions.append(
                LineItemBreakdown(
                    code="ATT_ADJ_DR",
                    name="Attendance Adjustment Deduction",
                    component_type=ComponentType.DEDUCTION,
                    amount=format_money(attendance_deduction, p),
                )
            )

        # Base gross before any PERCENTAGE_OF_GROSS earning components
        preliminary_gross = basic + total_allowances + overtime_pay + attendance_bonus
        for comp in gross_dependent_earnings:
            amt = quantize_money(preliminary_gross * (comp.percentage / Decimal("100")), p, r)
            total_allowances += amt
            earnings.append(
                LineItemBreakdown(
                    code=comp.code,
                    name=comp.name,
                    component_type=ComponentType.EARNING,
                    amount=format_money(amt, p),
                )
            )

        gross_pay = quantize_money(
            basic + total_allowances + overtime_pay + attendance_bonus, p, r
        )

        # 4. Unpaid leave deduction = applicable_daily_rate * unpaid_leave_days
        if policy.daily_rate_basis == DailyRateBasis.BASE_AND_ALLOWANCES_DIV_WORKING_DAYS:
            daily_rate_base = basic + total_allowances
        else:
            daily_rate_base = basic

        applicable_daily_rate_raw = daily_rate_base / working_days_dec
        applicable_daily_rate = quantize_money(applicable_daily_rate_raw, 4, r)
        unpaid_leave_deduction = quantize_money(
            applicable_daily_rate_raw * emp.unpaid_leave_days, p, r
        )
        if unpaid_leave_deduction > Decimal("0"):
            deductions.append(
                LineItemBreakdown(
                    code="UNPAID_LEAVE",
                    name="Unpaid Leave Deduction",
                    component_type=ComponentType.DEDUCTION,
                    amount=format_money(unpaid_leave_deduction, p),
                )
            )

        # 5. Fixed and percentage deductions
        component_deductions_total = Decimal("0")
        for comp in emp.components:
            if comp.component_type != ComponentType.DEDUCTION:
                continue
            if comp.calculation_type == CalculationType.FIXED:
                amt = quantize_money(comp.amount, p, r)
            elif comp.calculation_type == CalculationType.PERCENTAGE_OF_BASIC:
                amt = quantize_money(basic * (comp.percentage / Decimal("100")), p, r)
            else:
                amt = quantize_money(gross_pay * (comp.percentage / Decimal("100")), p, r)

            component_deductions_total += amt
            deductions.append(
                LineItemBreakdown(
                    code=comp.code,
                    name=comp.name,
                    component_type=ComponentType.DEDUCTION,
                    amount=format_money(amt, p),
                )
            )

        total_deductions = quantize_money(
            component_deductions_total + unpaid_leave_deduction + attendance_deduction, p, r
        )
        net_pay = quantize_money(gross_pay - total_deductions, p, r)

        if net_pay < Decimal("0"):
            if not policy.allow_negative_net_pay:
                warnings.append(
                    f"Calculated net_pay ({format_money(net_pay, p)}) was negative; clamped to 0.00 per policy"
                )
                net_pay = quantize_money(Decimal("0"), p, r)
            else:
                warnings.append("Net pay is negative under allow_negative_net_pay policy")

        return EmployeePayrollBreakdown(
            employee_id=emp.employee_id,
            employee_code=emp.employee_code,
            basic_salary=format_money(basic, p),
            total_allowances=format_money(quantize_money(total_allowances, p, r), p),
            overtime_pay=format_money(overtime_pay, p),
            attendance_bonus=format_money(attendance_bonus, p),
            gross_pay=format_money(gross_pay, p),
            unpaid_leave_deduction=format_money(unpaid_leave_deduction, p),
            applicable_daily_rate=format_money(applicable_daily_rate, 4),
            hourly_rate=format_money(hourly_rate, 4),
            attendance_deduction=format_money(attendance_deduction, p),
            total_deductions=format_money(total_deductions, p),
            net_pay=format_money(net_pay, p),
            earnings=earnings,
            deductions=deductions,
            warnings=warnings,
        )

    def calculate_run(self, req: PayrollCalculationRequest) -> PayrollCalculationResponse:
        input_hash = hashlib.sha256(req.model_dump_json().encode("utf-8")).hexdigest()
        cache_key = (req.payroll_period_code, req.idempotency_key, input_hash)
        if cache_key in self._idempotency_cache:
            return self._idempotency_cache[cache_key]

        p = req.policy.rounding_precision
        r = req.policy.rounding_mode

        items: list[EmployeePayrollBreakdown] = []
        total_gross = Decimal("0")
        total_deductions = Decimal("0")
        total_net = Decimal("0")

        for emp in req.employees:
            breakdown = self.calculate_employee(emp, req.working_days, req.policy)
            items.append(breakdown)
            total_gross += Decimal(breakdown.gross_pay)
            total_deductions += Decimal(breakdown.total_deductions)
            total_net += Decimal(breakdown.net_pay)

        total_gross_q = quantize_money(total_gross, p, r)
        total_deductions_q = quantize_money(total_deductions, p, r)
        total_net_q = quantize_money(total_net, p, r)

        canonical_payload = json.dumps(
            {
                "period": req.payroll_period_code,
                "idempotency_key": req.idempotency_key,
                "working_days": req.working_days,
                "items": [item.model_dump() for item in items],
            },
            sort_keys=True,
        )
        calc_hash = hashlib.sha256(canonical_payload.encode("utf-8")).hexdigest()

        response = PayrollCalculationResponse(
            payroll_period_code=req.payroll_period_code,
            idempotency_key=req.idempotency_key,
            currency=req.currency,
            working_days=req.working_days,
            rounding_precision=p,
            rounding_mode=r,
            employee_count=len(items),
            total_gross=format_money(total_gross_q, p),
            total_deductions=format_money(total_deductions_q, p),
            total_net=format_money(total_net_q, p),
            calculation_hash=calc_hash,
            items=items,
        )
        self._idempotency_cache[cache_key] = response
        return response

    def preview(self, req: PayrollPreviewRequest) -> EmployeePayrollBreakdown:
        return self.calculate_employee(req.employee, req.working_days, req.policy)

    def validate(self, req: PayrollCalculationRequest) -> PayrollValidationResponse:
        errors: list[str] = []
        warnings: list[str] = []
        period_calendar_days = (req.period_end - req.period_start).days + 1
        is_leap_feb = (
            req.period_start.month == 2
            and calendar.isleap(req.period_start.year)
            and period_calendar_days == 29
        )

        for emp in req.employees:
            if emp.basic_salary == Decimal("0"):
                warnings.append(f"Employee {emp.employee_code} has basic_salary = 0")
            if not emp.components:
                warnings.append(
                    f"Employee {emp.employee_code} has no additional salary components configured"
                )
            breakdown = self.calculate_employee(emp, req.working_days, req.policy)
            warnings.extend(breakdown.warnings)

        return PayrollValidationResponse(
            valid=len(errors) == 0,
            errors=errors,
            warnings=warnings,
            period_calendar_days=period_calendar_days,
            is_leap_year_february=is_leap_feb,
        )


payroll_calculator = PayrollCalculatorService()
