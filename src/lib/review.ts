/**
 * "Today's five": which questions to ask today.
 *
 * Coming back to something just as it starts to fade fixes it far better than
 * repeating it on the spot, so each right answer in a row pushes a question
 * further out, and a wrong one brings it back tomorrow. The five are mixed
 * across topics, because real decisions do not arrive sorted by chapter.
 */
import type { Question } from "@/content/types";
import type { Progress, QuestionRecord } from "./progress";

/** Days until a question is due, by how many times running it has been right. */
export const GAPS = [1, 2, 5, 12, 30, 60];
export const PER_DAY = 5;

const DAY = 86_400_000;
const dayNumber = (iso: string) => Math.round(Date.parse(`${iso}T00:00:00Z`) / DAY);

/** Days until due: 0 or less is due now. */
export function daysUntilDue(record: QuestionRecord, today: string): number {
  // records from before runs were counted say nothing about them: treat as one
  const run = record.run ?? (record.correct > 0 ? 1 : 0);
  const gap = GAPS[Math.min(run, GAPS.length - 1)];
  const last = dayNumber(record.last);
  if (!Number.isFinite(last)) return 0;
  return last + gap - dayNumber(today);
}

export function dueCount(progress: Progress, questions: Question[], today: string): number {
  return questions.filter((q) => progress[q.id] && daysUntilDue(progress[q.id], today) <= 0).length;
}

/** Up to five questions: the most overdue first, then new ones in lesson order. */
export function todaysFive(progress: Progress, questions: Question[], today: string): Question[] {
  const due = questions
    .filter((q) => progress[q.id] && daysUntilDue(progress[q.id], today) <= 0)
    .sort((a, b) => daysUntilDue(progress[a.id], today) - daysUntilDue(progress[b.id], today));
  const fresh = questions.filter((q) => !progress[q.id]);

  // New ones one topic at a time, so a first visit is a mix and not a chapter.
  const byTopic = new Map<string, Question[]>();
  for (const q of fresh) byTopic.set(q.topic, [...(byTopic.get(q.topic) ?? []), q]);
  const mixed: Question[] = [];
  while (mixed.length < fresh.length) {
    for (const list of byTopic.values()) {
      const q = list.shift();
      if (q) mixed.push(q);
    }
  }
  return apart([...due, ...mixed].slice(0, PER_DAY));
}

/** Reorders so the same topic does not come up twice in a row where that is possible. */
function apart(list: Question[]): Question[] {
  const left = list.slice();
  const out: Question[] = [];
  while (left.length > 0) {
    const last = out[out.length - 1]?.topic;
    const count = (t: string) => left.filter((q) => q.topic === t).length;
    const options = left.filter((q) => q.topic !== last);
    const from = options.length > 0 ? options : left;
    const next = from.reduce((a, b) => (count(b.topic) > count(a.topic) ? b : a));
    out.push(next);
    left.splice(left.indexOf(next), 1);
  }
  return out;
}

/** Whether today's five are done: five or more different questions answered today. */
export function doneToday(progress: Progress, today: string): boolean {
  return Object.values(progress).filter((r) => r.last === today).length >= PER_DAY;
}

/** The last seven days, oldest first, and whether anything was practised on each. */
export function lastWeek(progress: Progress, today: string): { date: string; practised: boolean }[] {
  const seen = new Set(Object.values(progress).flatMap((r) => r.days ?? [r.last]));
  return Array.from({ length: 7 }, (_, i) => {
    const date = new Date((dayNumber(today) - 6 + i) * DAY).toISOString().slice(0, 10);
    return { date, practised: seen.has(date) };
  });
}
