import type { Metadata } from "next";
import { PageHeader, Shell } from "@/components/ui";
import TradeForm from "./TradeForm";

export const metadata: Metadata = {
  title: "Grade a trade",
  description:
    "Drop in a chart screenshot and get your trade plan graded in seconds, on your own device. Then add the rest and keep it in a private journal.",
};

export default function JournalPage() {
  return (
    <Shell>
      <PageHeader
        eyebrow="Your journal"
        title="Grade a trade"
        lede="Drop in a picture of your chart and get your plan graded in seconds. Add the rest to grade the whole trade: how you sized it, timed it and stuck to it. What it made is shown separately, because that is a different question."
      />
      <TradeForm />
    </Shell>
  );
}
