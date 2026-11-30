import { NextResponse } from "next/server";
import { timingSafeEqual } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";
import { overall, runAndRecordChecks } from "@/lib/monitoring/health";
import { detectAttacks } from "@/lib/monitoring/detect";

export const dynamic = "force-dynamic";
export const maxDuration = 60;

/** `Authorization: Bearer $CRON_SECRET`, from Vercel Cron or the GitHub uptime workflow. Fails closed. */
function authorised(req: Request): boolean {
  const secret = process.env.CRON_SECRET;
  if (!secret) return false;
  const given = req.headers.get("authorization") ?? "";
  const expected = `Bearer ${secret}`;
  return given.length === expected.length && timingSafeEqual(Buffer.from(given), Buffer.from(expected));
}

/**
 * The scheduled monitor: checks every service, records changes, looks for attacks and alerts
 * the Hub super admins. Run every 10 minutes by .github/workflows/uptime.yml (Vercel's Hobby
 * plan runs its own cron only once a day; vercel.json keeps a daily run as a fallback).
 */
export async function GET(req: Request) {
  if (!authorised(req)) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const trigger = req.headers.get("x-monitor-trigger")?.slice(0, 40) || "schedule";
  const results = await runAndRecordChecks(trigger);
  const attacks = await detectAttacks();
  await createAdminClient().rpc("purge_platform_events").then(() => undefined, () => undefined);
  const status = overall(results);
  return NextResponse.json(
    { status, services: Object.fromEntries(results.map((r) => [r.service, r.status])), attacks: attacks.map((a) => a.id) },
    { status: status === "down" ? 503 : 200 },
  );
}
