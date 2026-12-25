import Link from "next/link";
import HeroTrade from "@/components/HeroTrade";
import { HERO_CHARTS } from "@/lib/heroCharts";
import { Card, Shell } from "@/components/ui";
import { INTRADAY_SCENARIOS } from "@/lib/scenarios";
import { LESSONS } from "@/content/lessons";
import { GLOSSARY } from "@/content/glossary";
import { TOOLS } from "@/content/tools";

export default function Home() {
  return (
    <>
      <section className="border-b border-border bg-surface">
        <div className="mx-auto grid max-w-6xl gap-10 px-4 py-12 sm:py-16 lg:grid-cols-[1fr_1.05fr] lg:items-center">
          <div>
            <h1 className="text-4xl font-bold leading-[1.08] sm:text-5xl xl:text-6xl">
              Get graded on how you trade, not what you make.
            </h1>
            <p className="mt-5 max-w-xl text-lg text-muted">
              Drop in a picture of your chart. It reads your entry, stop and
              target and grades the plan in seconds. Free, no account, and the
              picture never leaves your device.
            </p>
            <div className="mt-7 flex flex-wrap gap-3">
              <Link
                href="/journal/"
                className="rounded-xl bg-accent px-5 py-3 font-medium text-bg transition-transform duration-150 ease-out active:scale-[0.97]"
              >
                Grade my chart
              </Link>
              <Link
                href="/drills/"
                className="rounded-xl border border-border px-5 py-3 font-medium transition-colors hover:border-accent hover:text-accent"
              >
                Practise first
              </Link>
            </div>
            <p className="mt-4 max-w-xl text-sm text-muted">
              Never traded? Try the one on this page. Drag the stop and the
              target, watch the grade, then play it out.
            </p>
          </div>
          <HeroTrade charts={HERO_CHARTS} />
        </div>
      </section>

      <Shell>
        <section className="mt-4">
          <h2 className="font-display text-2xl font-bold sm:text-3xl">
            Every trade has two results
          </h2>
          <p className="mt-3 max-w-2xl text-muted">
            Whether you traded well and whether you made money are separate
            questions, and they come apart often. A single trade tells you almost
            nothing about your skill, because luck is loud in the short run. This
            is the idea the whole site is built around, so it is worth sitting
            with for a minute.
          </p>

          <div className="mt-6 grid grid-cols-2 gap-2 sm:gap-3">
            <p className="font-mono text-xs uppercase tracking-widest text-buy">
              Made money
            </p>
            <p className="font-mono text-xs uppercase tracking-widest text-sell">
              Lost money
            </p>

            <h3 className="col-span-2 mt-2 border-t border-border pt-3 font-display text-base font-semibold">
              You traded well
            </h3>

            <div className="card p-4">
              <h4 className="sr-only">Traded well, made money</h4>
              <p className="font-display font-semibold">Do it again</p>
              <p className="mt-1.5 text-sm text-muted">
                The plan was sound and it paid. Write down what you did so you
                can repeat it on purpose rather than by accident.
              </p>
            </div>

            <div className="card p-4">
              <h4 className="sr-only">Traded well, lost money</h4>
              <p className="font-display font-semibold">Nothing to fix</p>
              <p className="mt-1.5 text-sm text-muted">
                You followed your rules and the market went the other way. This
                is a normal cost of doing business. Changing your method here is
                the mistake.
              </p>
            </div>

            <h3 className="col-span-2 mt-3 border-t border-border pt-3 font-display text-base font-semibold">
              You traded badly
            </h3>

            <div className="rounded-xl border border-warn/40 bg-warn-soft p-4 text-warn">
              <h4 className="sr-only">Traded badly, made money</h4>
              <p className="font-display font-semibold">The dangerous one</p>
              <p className="mt-1.5 text-sm">
                You got paid for skipping the stop, sizing too big, or chasing.
                The money tells you it worked, so you do it again — bigger. This
                box is how most new accounts are eventually emptied.
              </p>
            </div>

            <div className="card p-4">
              <h4 className="sr-only">Traded badly, lost money</h4>
              <p className="font-display font-semibold">Honest feedback</p>
              <p className="mt-1.5 text-sm text-muted">
                It hurts, and it is the cheapest lesson on this grid. The
                mistake and the loss line up, so it is easy to learn from.
              </p>
            </div>
          </div>

          <p className="mt-5 max-w-2xl text-muted">
            Grading yourself on profit teaches you whatever happened to work
            today. Grading yourself on process teaches you the thing that keeps
            working. That is why the letter here never moves when the money does.
          </p>
        </section>

        <section className="mt-16 max-w-2xl">
          <h2 className="font-display text-xl font-semibold">
            The part most sites leave out
          </h2>
          <p className="mt-2 text-muted">
            Most people who try day trading lose money. Brokers in several
            countries have to publish the share of their own customers who lose,
            and no course or checklist changes those figures. Practising well
            makes you more likely to be in the smaller group, and nothing makes
            it certain.{" "}
            <Link
              href="/reality/"
              className="text-accent underline underline-offset-4"
            >
              The honest odds, in full
            </Link>
            .
          </p>
        </section>

        <h2 className="mt-16 font-display text-2xl font-bold sm:text-3xl">
          Get better a few minutes at a time
        </h2>
        <div className="mt-5 grid gap-4 sm:grid-cols-2 lg:grid-cols-3">
          <Card href="/drills/replay/" title="Replay drill" meta={`${INTRADAY_SCENARIOS.length} day-trade charts`}>
            Is it a setup or not? Plan the stop, target and size, then play the
            day forward one candle at a time. Half the charts are traps, and
            passing on those is the right answer.
          </Card>
          <Card href="/drills/candles/" title="Candle lab" meta="Draw it yourself">
            Draw five minutes of price with your finger and watch the candle it
            makes. The quickest way to understand a wick.
          </Card>
          <Card href="/drills/" title="Today’s five" meta="Three minutes a day">
            Five mixed questions that come back just as you would start to forget
            them, including trades that made money and were still bad.
          </Card>
          <Card href="/learn/" title="Learn" meta={`${LESSONS.length} lessons`}>
            Risk, position size, stops, R-multiples, setups and the mistakes
            that end accounts. Plain English, with the arithmetic worked out.
          </Card>
          <Card href="/drills/chart/" title="Chart practice" meta="Markup">
            Mark your entry, stop and target on a chart before you know what
            happens next, then see what your plan was actually worth.
          </Card>
          <Card href="/tools/" title="Calculators" meta={`${TOOLS.length} calculators`}>
            Position size, risk in money and percent, reward against risk,
            breakeven win rate. The sums you should do before every trade.
          </Card>
          <Card
            href="/glossary/"
            title="Glossary"
            meta={`${GLOSSARY.length} terms`}
          >
            Every term this site uses, defined once and without assuming you
            already know the next one.
          </Card>
          <Card href="/journal/history/" title="Your journal" meta="Statistics">
            Your logged trades, your average grade, your habits ranked by how
            often they slip, and what your results look like measured in risk.
          </Card>
        </div>

        <div className="card mt-12 p-6">
          <h2 className="font-display text-xl font-semibold">
            Your journal stays in your browser
          </h2>
          <p className="mt-2 max-w-2xl text-muted">
            There is no account and no sign-up. Your trades and pictures are saved in
            this browser, and pictures are read on your own device, so nothing you
            enter is sent anywhere. It also means your journal does not follow you to
            another device, and clearing your browser data deletes it.
          </p>
        </div>
      </Shell>
    </>
  );
}
