import { GradePill } from "@/components/ui";
import type { PlanGrade } from "@/lib/planGrade";

/** The letter for a plan, and the reasons, announced as they change. */
export default function PlanVerdict({ grade, children }: { grade: PlanGrade; children?: React.ReactNode }) {
  return (
    <div>
      <div className="flex items-center gap-3">
        <GradePill letter={grade.letter} size="lg" />
        <div>
          <p className="font-mono text-[11px] uppercase tracking-widest text-muted">Your plan</p>
          <p aria-live="polite" className="font-display text-lg font-semibold leading-snug">
            {grade.headline}
          </p>
        </div>
      </div>
      <ul className="mt-3 space-y-2 text-sm">
        {grade.points.map((p) => (
          <li key={p.text} className="flex gap-2">
            <span aria-hidden className={p.ok ? "text-buy" : "text-sell"}>{p.ok ? "✓" : "✗"}</span>
            <span className="text-muted">{p.text}</span>
          </li>
        ))}
      </ul>
      {children}
    </div>
  );
}
