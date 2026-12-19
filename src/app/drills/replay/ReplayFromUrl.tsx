"use client";

import { useSearchParams } from "next/navigation";
import ReplayPractice, { parseSkill } from "./ReplayPractice";

/**
 * Reads `?skill=` from the address. The page is built ahead of time, where the
 * address is unknown, so this must sit inside a Suspense boundary (see
 * node_modules/next/dist/docs/01-app/03-api-reference/04-functions/use-search-params.md).
 */
export default function ReplayFromUrl() {
  const params = useSearchParams();
  return <ReplayPractice skill={parseSkill(params?.get("skill"))} />;
}
