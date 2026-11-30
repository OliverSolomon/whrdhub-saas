import { createAdminClient } from "@/lib/supabase/admin";
import { authBaseUrl } from "@/lib/auth/server";
import { listObjects } from "@/lib/storage/neon";
import { encryptionConfigured } from "@/lib/crypto";
import { recordEvent } from "./events";
import { alertAdmins } from "./alert";

/**
 * Health checks for everything the Hub depends on. Each check has a time limit, so one hung
 * service cannot hang the rest, and each answers up, degraded (working but something is off)
 * or down. Results are written to platform_service_status; a change of state is written to
 * platform_events and, when something goes down or comes back, the Hub super admins are told.
 */

export type Status = "up" | "degraded" | "down";

export interface CheckResult {
  service: string;
  label: string;
  status: Status;
  latencyMs: number;
  message: string;
  /** Down here stops people reporting or signing in: the whole platform is down for them. */
  critical: boolean;
}

const TIMEOUT_MS = 8000;

async function timed(
  service: string,
  label: string,
  critical: boolean,
  run: () => Promise<{ status: Status; message: string }>,
): Promise<CheckResult> {
  const start = Date.now();
  try {
    const result = await Promise.race([
      run(),
      new Promise<never>((_, reject) => setTimeout(() => reject(new Error(`no answer within ${TIMEOUT_MS / 1000} seconds`)), TIMEOUT_MS)),
    ]);
    const latencyMs = Date.now() - start;
    // Working, but slow enough that people will notice.
    const slow = result.status === "up" && latencyMs > 4000;
    return { service, label, critical, latencyMs, status: slow ? "degraded" : result.status, message: slow ? `Slow: ${latencyMs} ms. ${result.message}` : result.message };
  } catch (e) {
    return { service, label, critical, latencyMs: Date.now() - start, status: "down", message: (e as Error).message.slice(0, 300) };
  }
}

async function reachable(url: string, init?: RequestInit): Promise<{ status: Status; message: string }> {
  const res = await fetch(url, { cache: "no-store", ...init });
  if (res.status >= 500) return { status: "down", message: `Answered ${res.status}.` };
  if (res.status === 402 || res.status === 429) return { status: "degraded", message: `Answered ${res.status} (quota or rate limit).` };
  return { status: "up", message: `Reachable (answered ${res.status}).` };
}

export async function runChecks(): Promise<CheckResult[]> {
  return Promise.all([
    timed("database", "Database (Neon Data API)", true, async () => {
      const { error } = await createAdminClient().from("profiles").select("id").limit(1);
      if (error) return { status: "down", message: error.message };
      return { status: "up", message: "Read a row." };
    }),
    timed("auth", "Sign-in (Neon Auth)", true, async () => {
      const base = authBaseUrl();
      if (!base) return { status: "down", message: "NEON_AUTH_BASE_URL is not set." };
      return reachable(`${base}/ok`);
    }),
    timed("storage", "File storage", false, async () => {
      if (!process.env.AWS_ENDPOINT_URL_S3) return { status: "down", message: "Storage is not configured (AWS_ENDPOINT_URL_S3)." };
      await listObjects("media", "");
      return { status: "up", message: "Listed the media bucket." };
    }),
    timed("email", "Email (Mailtrap)", false, async () => {
      if (!process.env.MAILTRAP_SENDING_TOKEN) return { status: "degraded", message: "MAILTRAP_SENDING_TOKEN is not set: no emails go out." };
      return reachable("https://send.api.mailtrap.io/", { method: "HEAD" });
    }),
    timed("encryption", "Report encryption keys", true, async () => {
      // Without them no report can be filed (see the 23 November learning).
      return encryptionConfigured()
        ? { status: "up", message: "Keys present and well formed." }
        : { status: "down", message: "DATA_ENCRYPTION_KEYS or BLIND_INDEX_KEY is missing or malformed: reports cannot be filed." };
    }),
    timed("monitoring", "Monitoring set-up", false, async () => {
      const missing = ["CRON_SECRET"].filter((k) => !process.env[k]);
      return missing.length
        ? { status: "degraded", message: `${missing.join(", ")} not set: the scheduled checks cannot run.` }
        : { status: "up", message: "Scheduled checks can run." };
    }),
  ]);
}

/** Run every check, store the results, log changes of state and alert on outages and recoveries. */
export async function runAndRecordChecks(trigger: string): Promise<CheckResult[]> {
  const results = await runChecks();
  let previous = new Map<string, string>();
  const db = createAdminClient();
  try {
    const { data } = await db.from("platform_service_status").select("service, status");
    previous = new Map((data ?? []).map((r) => [r.service as string, r.status as string]));
  } catch {
    // The table may not exist yet, or the database is the thing that is down.
  }

  const now = new Date().toISOString();
  await Promise.all(results.map(async (r) => {
    const before = previous.get(r.service);
    const changed = before !== r.status;
    try {
      await db.from("platform_service_status").upsert({
        service: r.service, label: r.label, status: r.status, latency_ms: r.latencyMs,
        message: r.message, checked_at: now, ...(changed ? { since: now } : {}),
      }, { onConflict: "service" });
    } catch {
      // Recorded in the event below, or in the hosting logs when even that fails.
    }
    if (!changed) return;
    if (before === undefined && r.status === "up") return; // first sight of a healthy service: nothing to say
    const recovered = r.status === "up";
    const severity = recovered ? "info" : r.status === "down" ? (r.critical ? "critical" : "warning") : "warning";
    const message = recovered ? `${r.label} is working again.` : `${r.label} is ${r.status}: ${r.message}`;
    await recordEvent({ kind: "health", severity, source: r.service, message, detail: { from: before ?? "unknown", to: r.status, latencyMs: r.latencyMs, trigger }, dedupeSeconds: 0 });
    if (r.status === "down" || (recovered && before === "down")) {
      await alertAdmins({ title: recovered ? `Back up: ${r.label}` : `Down: ${r.label}`, body: message, tag: `health-${r.service}`, urgent: !recovered && r.critical });
    }
  }));
  return results;
}

export function overall(results: CheckResult[]): Status {
  if (results.some((r) => r.critical && r.status === "down")) return "down";
  if (results.some((r) => r.status !== "up")) return "degraded";
  return "up";
}
