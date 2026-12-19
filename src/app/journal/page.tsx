import type { Metadata } from "next";
import { PageHeader, Shell } from "@/components/ui";
import TradeForm from "./TradeForm";

export const metadata: Metadata = {
  title: "Log a trade",
  description:
    "Record a real trade — entry, stop, target, size and the reason you took it — and get it graded on the process rather than the profit. Your journal stays in your browser.",
};

export default function JournalPage() {
  return (
    <Shell>
      <PageHeader
        eyebrow="Your journal"
        title="Log a trade"
        lede="Drop in a screenshot of your chart and type the prices from it, or have the AI reader fill them in for you to check. You get a grade on the decisions you controlled — the money it made or lost is reported separately, because those are two different results."
      />
      <TradeForm />
    </Shell>
  );
}
