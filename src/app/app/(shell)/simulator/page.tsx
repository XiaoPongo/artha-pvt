"use client";

import { useMemo, useState } from "react";
import { FlaskConical, Info } from "lucide-react";
import type { CurrencyCode } from "@/types/finance";
import { useLedgerView } from "@/lib/app/selectors";
import { affordOneTime, emergencyRunwayMonths, loanEmi, monthsToTarget, projectWealth, SimulationError, type LoanResult, type Projection } from "@/lib/finance/simulator";
import { formatCompact, formatMoney, formatPercent } from "@/lib/finance/money";
import { cn } from "@/lib/utils/misc";
import { Card, CardHeader } from "@/components/ui/card";
import { AmountInput, Field, TextInput } from "@/components/ui/field";
import { Pill } from "@/components/ui/feedback";
import { Chart } from "@/components/charts/chart";
import type { ChartData } from "@/lib/app/selectors";

/** Runs a simulator function, turning an out-of-range scenario into a visible error instead of a crash. */
function runSimulation<T>(fn: () => T): { ok: true; value: T } | { ok: false; message: string } {
  try {
    return { ok: true, value: fn() };
  } catch (error) {
    if (error instanceof SimulationError) return { ok: false, message: error.message };
    if (error instanceof RangeError) return { ok: false, message: "These numbers go beyond the largest amount the simulator can show exactly. Try smaller amounts." };
    throw error;
  }
}

/** All figures on this screen are hypothetical: nothing here touches the ledger. */
export default function SimulatorPage() {
  const { ready, view } = useLedgerView();
  const currency: CurrencyCode = "INR";

  const [monthlySaving, setMonthlySaving] = useState<number | null>(500000);
  const [years, setYears] = useState("10");
  const [returnRate, setReturnRate] = useState("11");
  const [target, setTarget] = useState<number | null>(10000000);
  const [saved, setSaved] = useState<number | null>(null);
  const [essentials, setEssentials] = useState<number | null>(null);
  const [price, setPrice] = useState<number | null>(6000000);
  const [loanPrincipal, setLoanPrincipal] = useState<number | null>(80000000);
  const [loanRate, setLoanRate] = useState("9");
  const [loanYears, setLoanYears] = useState("5");

  const liquid = view?.netWorth.liquidMinor ?? 0;
  const actualSaved = saved ?? 0;

  const projection = useMemo(
    () =>
      runSimulation(() =>
        projectWealth({
          startMinor: actualSaved,
          monthlyContributionMinor: monthlySaving ?? 0,
          annualReturnRate: (Number(returnRate) || 0) / 100,
          years: Math.max(1, Math.min(50, Math.round(Number(years) || 10))),
          annualInflationRate: 0.06
        })
      ),
    [actualSaved, monthlySaving, returnRate, years]
  );

  const chart: ChartData = {
    labels: projection.ok ? projection.value.points.map((point) => `Y${point.year}`) : [],
    series: [
      { key: "nominal", label: "Balance", colour: "#C0FF35", values: projection.ok ? projection.value.points.map((point) => point.balanceMinor) : [] },
      { key: "contributed", label: "You put in", colour: "#6F786F", values: projection.ok ? projection.value.points.map((point) => point.contributedMinor) : [] }
    ]
  };

  const reachMonths = useMemo(
    () => runSimulation(() => monthsToTarget(target ?? 0, actualSaved, monthlySaving ?? 0, (Number(returnRate) || 0) / 100)),
    [target, actualSaved, monthlySaving, returnRate]
  );
  const runway = useMemo(() => runSimulation(() => emergencyRunwayMonths(liquid, essentials ?? 0)), [liquid, essentials]);
  const affordability = useMemo(() => runSimulation(() => affordOneTime(price ?? 0, liquid, 0, monthlySaving ?? 0)), [price, liquid, monthlySaving]);
  const loan = useMemo(
    () =>
      runSimulation(() =>
        loanEmi({ principalMinor: loanPrincipal ?? 0, annualRatePercent: Number(loanRate) || 0, months: Math.max(1, Math.round(Number(loanYears) || 5)) * 12 })
      ),
    [loanPrincipal, loanRate, loanYears]
  );

  if (!ready || !view) {
    return (
      <div className="flex items-center justify-center py-20" aria-busy="true">
        <FlaskConical className="h-6 w-6 animate-spin text-fg-3" aria-hidden />
      </div>
    );
  }

  const yearsNumber = Math.max(1, Math.min(50, Math.round(Number(years) || 10)));

  return (
    <div className="flex flex-col gap-5">
      <h1 className="sr-only">Financial simulator</h1>
      <div>
        <h2 className="text-[28px] leading-tight font-semibold tracking-tight text-fg">Simulator</h2>
        <p className="mt-1 text-sm text-fg-3">Try what-ifs with plain arithmetic. Nothing here changes your ledger, and nothing is advice.</p>
      </div>

      <p className="flex items-start gap-2 rounded-2xl border border-lime-line bg-lime/5 px-4 py-3 text-xs leading-relaxed text-fg-2">
        <Info className="mt-0.5 h-4 w-4 shrink-0 text-lime" aria-hidden />
        Every number on this screen is hypothetical. Returns are entered by you, not predicted, and the same input always gives the same answer.
      </p>

      <Card>
        <CardHeader title="What if I save every month?" hint="Compound growth at a rate you choose" />
        <div className="grid gap-5 sm:grid-cols-3">
          <Field label="Monthly saving" htmlFor="sim-monthly">
            <AmountInput id="sim-monthly" symbol="₹" value={monthlySaving} onChange={setMonthlySaving} />
          </Field>
          <Field label="For how long" hint="Years" htmlFor="sim-years">
            <TextInput id="sim-years" inputMode="numeric" value={years} onChange={(event) => setYears(event.target.value.replace(/\D/g, ""))} />
          </Field>
          <Field label="Expected yearly return" hint="Percent. Bank deposits sit near 6–7, index funds have historically averaged more." htmlFor="sim-rate">
            <TextInput id="sim-rate" inputMode="decimal" value={returnRate} onChange={(event) => setReturnRate(event.target.value.replace(/[^\d.]/g, ""))} />
          </Field>
        </div>
        <div className="mt-5 flex flex-wrap items-baseline gap-x-6 gap-y-2">
          {projection.ok ? (
            <>
              <p className="text-sm text-fg-2">
                After {yearsNumber} {yearsNumber === 1 ? "year" : "years"}:{" "}
                <span className="display-figure text-xl text-lime">{formatMoney(projection.value.finalMinor, currency, { hideDecimals: true })}</span>
              </p>
              <p className="text-sm text-fg-3">You put in {formatMoney(projection.value.totalContributedMinor, currency, { hideDecimals: true })} · growth does the rest.</p>
            </>
          ) : (
            <Pill tone="warning">{projection.message}</Pill>
          )}
        </div>
        {projection.ok && projection.value.points.length > 1 ? <Chart data={chart} kind="area" height={200} currency={currency} className="mt-4" /> : null}
      </Card>

      <div className="grid gap-4 lg:grid-cols-2">
        <Card>
          <CardHeader title="When do I reach a goal?" hint="At your saving pace and return" />
          <div className="grid gap-5 sm:grid-cols-2">
            <Field label="Goal amount" htmlFor="sim-target">
              <AmountInput id="sim-target" symbol="₹" value={target} onChange={setTarget} />
            </Field>
            <Field label="Already saved" hint={`Leave empty for zero. You currently have ${formatCompact(liquid, currency)} liquid.`} htmlFor="sim-saved">
              <AmountInput id="sim-saved" symbol="₹" value={saved} onChange={setSaved} />
            </Field>
          </div>
          <p className="mt-4 text-sm text-fg-2">
            {reachMonths.ok ? (
              reachMonths.value === 0 ? (
                <span className="font-medium text-positive">Already there.</span>
              ) : reachMonths.value === null ? (
                "Never, at this pace. Save something each month, or lower the goal."
              ) : (
                <>
                  <span className="display-figure text-xl text-lime">{reachMonths.value}</span> {reachMonths.value === 1 ? "month" : "months"} — around{" "}
                  {new Date(new Date().getFullYear(), new Date().getMonth() + reachMonths.value, 1).toLocaleDateString("en-IN", { month: "short", year: "numeric" })}.
                </>
              )
            ) : (
              <Pill tone="warning">{reachMonths.message}</Pill>
            )}
          </p>
        </Card>

        <Card>
          <CardHeader title="How long does my money last?" hint="Your liquid balance against monthly essentials" />
          <Field label="Essential spending a month" hint={`Rent, food, travel, bills. Around ${formatCompact(Math.round((view.report.previousTotals.expenseMinor || 0) * 0.6), currency)} if your last month is a guide.`} htmlFor="sim-essentials">
            <AmountInput id="sim-essentials" symbol="₹" value={essentials} onChange={setEssentials} />
          </Field>
          <p className="mt-4 text-sm text-fg-2">
            With {formatMoney(liquid, currency, { hideDecimals: true })} available and no income:{" "}
            {essentials !== null && essentials > 0 ? (
              runway.ok && runway.value !== null ? (
                <span className="display-figure text-xl text-lime">{runway.value} {runway.value === 1 ? "month" : "months"}</span>
              ) : (
                <span className="text-fg-3">—</span>
              )
            ) : (
              <span className="text-fg-3">enter your essentials to see the runway</span>
            )}
          </p>
          {runway.ok && runway.value !== null && runway.value < 6 ? <Pill tone="warning" className="mt-2">Under six months — most guides suggest three to six.</Pill> : null}
        </Card>

        <Card>
          <CardHeader title="Can I afford it?" hint="One purchase, without touching your buffer" />
          <Field label="Purchase price" htmlFor="sim-price">
            <AmountInput id="sim-price" symbol="₹" value={price} onChange={setPrice} />
          </Field>
          <dl className="mt-4 flex flex-col gap-2 text-sm">
            {affordability.ok ? (
              <>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-3">Left after buying</dt>
                  <dd className="tnum font-medium text-fg">{formatMoney(affordability.value.leftAfterMinor, currency, { hideDecimals: true })}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-3">Can you pay today?</dt>
                  <dd className={cn("font-medium", affordability.value.affordableNow ? "text-positive" : "text-warning")}>{affordability.value.affordableNow ? "Yes, with your whole balance" : "Not from this balance alone"}</dd>
                </div>
                {affordability.value.monthsToSave !== null && affordability.value.monthsToSave > 0 ? (
                  <div className="flex items-center justify-between gap-4">
                    <dt className="text-fg-3">Or save up in</dt>
                    <dd className="tnum font-medium text-fg">
                      {affordability.value.monthsToSave} {affordability.value.monthsToSave === 1 ? "month" : "months"}
                    </dd>
                  </div>
                ) : null}
              </>
            ) : (
              <div className="flex items-center justify-between gap-4">
                <dt className="text-fg-3">Affordability</dt>
                <dd><Pill tone="warning">{affordability.message}</Pill></dd>
              </div>
            )}
          </dl>
          <p className="mt-3 text-xs text-fg-3">This checks your liquid balance of {formatCompact(liquid, currency)} only. It does not know about upcoming bills.</p>
        </Card>

        <Card>
          <CardHeader title="What does a loan cost?" hint="Reducing-balance EMI, rounded up to the rupee" />
          <div className="grid gap-5 sm:grid-cols-3">
            <Field label="Loan amount" htmlFor="sim-principal">
              <AmountInput id="sim-principal" symbol="₹" value={loanPrincipal} onChange={setLoanPrincipal} />
            </Field>
            <Field label="Yearly interest" hint="Percent" htmlFor="sim-loan-rate">
              <TextInput id="sim-loan-rate" inputMode="decimal" value={loanRate} onChange={(event) => setLoanRate(event.target.value.replace(/[^\d.]/g, ""))} />
            </Field>
            <Field label="Years" htmlFor="sim-loan-years">
              <TextInput id="sim-loan-years" inputMode="numeric" value={loanYears} onChange={(event) => setLoanYears(event.target.value.replace(/\D/g, ""))} />
            </Field>
          </div>
          {loan.ok ? (
            loan.value ? (
              <dl className="mt-4 flex flex-col gap-2 text-sm">
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-3">Monthly EMI</dt>
                  <dd className="display-figure text-lg text-lime">{formatMoney(loan.value.emiMinor, currency)}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-3">Total interest</dt>
                  <dd className="tnum font-medium text-fg">{formatMoney(loan.value.totalInterestMinor, currency, { hideDecimals: true })}</dd>
                </div>
                <div className="flex items-center justify-between gap-4">
                  <dt className="text-fg-3">You repay in all</dt>
                  <dd className="tnum font-medium text-fg">{formatMoney(loan.value.totalPayableMinor, currency, { hideDecimals: true })}</dd>
                </div>
              </dl>
            ) : (
              <p className="mt-4 text-sm text-fg-3">Enter an amount to see the EMI.</p>
            )
          ) : (
            <p className="mt-4"><Pill tone="warning">{loan.message}</Pill></p>
          )}
        </Card>
      </div>
    </div>
  );
}
