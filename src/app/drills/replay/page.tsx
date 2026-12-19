import type { Metadata } from "next";
import Link from "next/link";
import { Suspense } from "react";
import ReplayDrill from "./ReplayDrill";
import ReplayFromUrl from "./ReplayFromUrl";
import SkillPanel from "@/components/SkillPanel";
import { Shell, PageHeader } from "@/components/ui";

export const metadata: Metadata = {
  title: "Replay drill",
  description:
    "Decide whether a 5-minute chart holds a setup, plan the stop, target and size, then watch it play out one candle at a time until the closing bell. Each decision is marked on its own; the result never is.",
};

export default function ReplayDrillPage() {
  return (
    <Shell>
      <PageHeader
        eyebrow="Drills"
        title="Replay"
        lede="A chart stops at a decision. Say whether it is a setup, plan the trade if it is, then play it forward one candle at a time. Day trades are closed by the bell at 16:00. Half the charts are not setups — passing on those is the right answer."
      />

      <div className="grid gap-8 lg:grid-cols-[minmax(0,1fr)_300px]">
        {/* The address (?skill=) is only known in the browser. The built page
            shows the drill as it is with no skill named. */}
        <Suspense fallback={<ReplayDrill />}>
          <ReplayFromUrl />
        </Suspense>
        <aside>
          <SkillPanel showLink={false} />
        </aside>
      </div>

      <p className="mt-8 text-sm">
        <Link href="/drills/" className="text-accent underline underline-offset-4">
          &larr; Back to the other drills
        </Link>
      </p>
    </Shell>
  );
}
