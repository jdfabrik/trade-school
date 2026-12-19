/**
 * The skill profile: which part of a trade you get wrong most often.
 *
 * Fed by the replay drill only. The journal's grade checks map onto the same
 * skills (skillForCheck) so a weak habit there can link to the drill that
 * practises it, but real trades are not mixed into practice scores. Stored in this browser
 * only, and every read and write is wrapped: storage throws in private windows
 * and when site data is blocked, and the drill must still work there.
 */

export type SkillId = "spotting" | "stop" | "target" | "sizing" | "discipline";

export interface Skill {
  id: SkillId;
  label: string;
  /** One line on what getting it right looks like. */
  what: string;
}

export const SKILLS: Skill[] = [
  { id: "spotting", label: "Spotting the setup", what: "Trading only when the chart matches your setup, and passing when it does not." },
  { id: "stop", label: "Placing the stop", what: "Putting the stop where the idea is proved wrong, beyond ordinary movement." },
  { id: "target", label: "Setting the target", what: "Only taking trades where the target is at least twice the risk." },
  { id: "sizing", label: "Sizing the position", what: "Working out shares from the stop so a loss costs 1% of the account." },
  { id: "discipline", label: "Sticking to the plan", what: "Letting the stop or the target end the trade, not a feeling." },
];

export interface SkillRecord {
  attempts: number;
  correct: number;
  /** 1 for right, 0 for wrong, most recent last. */
  recent: number[];
}

export type SkillProfile = Partial<Record<SkillId, SkillRecord>>;

const KEY = "ts:skills:v1";
const RECENT = 20;
/** Fewer than this and a rate is noise. */
export const MIN_ATTEMPTS = 3;
/** At or above this recent rate, a skill is not worth nagging about. */
const SOLID = 0.8;

export function loadSkills(): SkillProfile {
  try {
    const raw = window.localStorage.getItem(KEY);
    if (!raw) return {};
    const parsed: unknown = JSON.parse(raw);
    return parsed && typeof parsed === "object" ? (parsed as SkillProfile) : {};
  } catch {
    return {};
  }
}

function save(profile: SkillProfile): void {
  try {
    window.localStorage.setItem(KEY, JSON.stringify(profile));
  } catch {
    /* the drill still works; it just will not remember */
  }
}

export function recordMarks(marks: { skill: SkillId; correct: boolean }[]): SkillProfile {
  const profile = loadSkills();
  for (const m of marks) {
    const prior = profile[m.skill] ?? { attempts: 0, correct: 0, recent: [] };
    profile[m.skill] = {
      attempts: prior.attempts + 1,
      correct: prior.correct + (m.correct ? 1 : 0),
      recent: [...prior.recent, m.correct ? 1 : 0].slice(-RECENT),
    };
  }
  save(profile);
  return profile;
}

export function clearSkills(): void {
  try {
    window.localStorage.removeItem(KEY);
  } catch {
    /* ignore */
  }
}

export interface SkillSummary extends Skill {
  attempts: number;
  /** Over the last twenty, or null if never tried. */
  recentRate: number | null;
}

export function summary(profile: SkillProfile): SkillSummary[] {
  return SKILLS.map((s) => {
    const r = profile[s.id];
    const recentRate = r && r.recent.length ? r.recent.reduce((a, b) => a + b, 0) / r.recent.length : null;
    return { ...s, attempts: r?.attempts ?? 0, recentRate };
  });
}

/**
 * The skill most worth practising next: the worst recent record among skills
 * tried at least three times, unless every one of them is already solid.
 */
export function weakestSkill(profile: SkillProfile): SkillSummary | null {
  const candidates = summary(profile).filter(
    (s) => s.attempts >= MIN_ATTEMPTS && s.recentRate !== null && s.recentRate < SOLID,
  );
  if (!candidates.length) return null;
  return candidates.sort((a, b) => (a.recentRate as number) - (b.recentRate as number))[0];
}

/** Which skill a failed journal check is evidence about. */
const CHECK_SKILL: Record<string, SkillId> = {
  "stop-set": "stop",
  "risk-size": "sizing",
  "size-matches-stop": "sizing",
  affordable: "sizing",
  "reward-risk": "target",
  "setup-named": "spotting",
  "reason-written": "spotting",
  "stop-held": "discipline",
  composure: "discipline",
};

export function skillForCheck(checkId: string): SkillId | null {
  return CHECK_SKILL[checkId] ?? null;
}
