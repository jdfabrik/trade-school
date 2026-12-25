import type { Metadata } from "next";
import Link from "next/link";
import { PageHeader, Shell } from "@/components/ui";
import CandleLab from "./CandleLab";

export const metadata: Metadata = {
  title: "Candle lab",
  description:
    "Draw five minutes of price movement with your finger or mouse and watch the candle it makes. Six short challenges that teach what bodies and wicks really mean.",
};

export default function CandlesPage() {
  return (
    <Shell>
      <PageHeader
        eyebrow="Candle lab"
        title="Draw the price, make the candle"
        lede="Every candle is a few minutes of buying and selling squeezed into four prices. Draw the minutes yourself and see what survives."
      />
      <CandleLab />
      <p className="mt-10 max-w-2xl text-sm text-muted">
        Next, put candles to work: read them in{" "}
        <Link href="/learn/setups/" className="text-accent underline underline-offset-4">the setups lesson</Link>, or trade
        them in the{" "}
        <Link href="/drills/replay/" className="text-accent underline underline-offset-4">replay drill</Link>.
      </p>
    </Shell>
  );
}
