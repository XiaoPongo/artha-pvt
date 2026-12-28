"use client";

import type { ReactNode } from "react";
import { Check } from "lucide-react";
import type { TxType } from "@/types/finance";
import { cn } from "@/lib/utils/misc";
import { Row } from "@/components/ui/card";
import { Button } from "@/components/ui/button";
import { Sheet } from "@/components/ui/sheet";
import { TYPE_META } from "@/components/ui/finance";

export interface Choice {
  value: string;
  label: string;
  sub?: ReactNode;
  icon?: ReactNode;
}

interface ChoiceSheetProps {
  open: boolean;
  onClose: () => void;
  title: string;
  /** Label of the "no filter" row at the top. */
  allLabel: string;
  options: Choice[];
  value: string | null;
  onPick: (value: string | null) => void;
}

/** Single-choice filter: one account, one category or one merchant. */
export function ChoiceSheet({ open, onClose, title, allLabel, options, value, onPick }: ChoiceSheetProps) {
  const pick = (next: string | null) => {
    onPick(next);
    onClose();
  };
  return (
    <Sheet open={open} onClose={onClose} title={title}>
      <div className="overflow-hidden rounded-2xl border border-line">
        <Row
          interactive
          pressed={value === null}
          onClick={() => pick(null)}
          className="border-b border-line aria-[pressed=true]:bg-lime/10"
          leading={
            <span className="flex h-10 w-10 items-center justify-center rounded-xl border border-line bg-surface-2 text-fg-2">{value === null ? <Check className="h-4 w-4 text-lime" aria-hidden /> : null}</span>
          }
          title={allLabel}
        />
        {options.map((option) => {
          const active = option.value === value;
          return (
            <Row
              key={option.value}
              interactive
              pressed={active}
              onClick={() => pick(option.value)}
              className="border-b border-line last:border-b-0 aria-[pressed=true]:bg-lime/10"
              leading={option.icon ?? <span className="h-10 w-10" />}
              title={option.label}
              sub={option.sub}
              trailing={active ? <Check className="h-4 w-4 text-lime" aria-hidden /> : null}
            />
          );
        })}
      </div>
    </Sheet>
  );
}

const TYPE_GROUPS: Array<{ title: string; types: TxType[] }> = [
  { title: "Money out", types: ["expense", "loan_repayment", "goal_contribution"] },
  { title: "Money in", types: ["income", "refund", "reimbursement", "loan_disbursement", "goal_withdrawal"] },
  { title: "Between accounts", types: ["transfer", "adjustment"] }
];

interface TypeSheetProps {
  open: boolean;
  onClose: () => void;
  /** Empty means every type. */
  value: TxType[];
  onChange: (types: TxType[]) => void;
}

/** Multi-choice filter by entry type. */
export function TypeSheet({ open, onClose, value, onChange }: TypeSheetProps) {
  function toggle(type: TxType) {
    onChange(value.includes(type) ? value.filter((item) => item !== type) : [...value, type]);
  }

  return (
    <Sheet
      open={open}
      onClose={onClose}
      title="Entry types"
      description="Showing a type on its own hides everything else."
      footer={<Button className="w-full">Done</Button>}
    >
      <div className="flex flex-col gap-4">
        {TYPE_GROUPS.map((group) => (
          <div key={group.title}>
            <p className="mono-label mb-1.5 px-1">{group.title}</p>
            <div className="overflow-hidden rounded-2xl border border-line">
              {group.types.map((type) => {
                const Icon = TYPE_META[type].icon;
                const active = value.includes(type);
                return (
                  <Row
                    key={type}
                    interactive
                    pressed={active}
                    onClick={() => toggle(type)}
                    className="border-b border-line last:border-b-0 aria-[pressed=true]:bg-lime/10"
                    leading={
                      <span className={cn("flex h-10 w-10 items-center justify-center rounded-xl border", active ? "border-lime-line bg-lime/10 text-lime" : "border-line bg-surface-2 text-fg-2")}>
                        <Icon className="h-4 w-4" aria-hidden />
                      </span>
                    }
                    title={TYPE_META[type].label}
                    trailing={
                      <span className={cn("flex h-5 w-5 items-center justify-center rounded-full border", active ? "border-lime bg-lime text-ink" : "border-line-strong")} aria-hidden>
                        {active ? <Check className="h-3 w-3" strokeWidth={3} /> : null}
                      </span>
                    }
                  />
                );
              })}
            </div>
          </div>
        ))}
      </div>
    </Sheet>
  );
}
