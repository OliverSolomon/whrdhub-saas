import { createHmac } from "node:crypto";
import { createAdminClient } from "@/lib/supabase/admin";

/**
 * The platform log (supabase/026_platform_logs.sql). Server only.
 *
 * Recording is best effort and never throws: a log that cannot be written must not take down
 * the request that triggered it. When the database itself is the thing that is down, the line
 * still reaches the hosting logs through console.error, and the outside uptime check
 * (.github/workflows/uptime.yml) notices from the health endpoint.
 */

export type EventKind = "health" | "security" | "error" | "info";
export type Severity = "info" | "warning" | "critical";

export interface EventInput {
  kind: EventKind;
  severity: Severity;
  source: string;
  message: string;
  detail?: Record<string, unknown>;
  /** Same fingerprint inside `dedupeSeconds` adds to one row's hit count instead of a new row. */
  fingerprint?: string;
  dedupeSeconds?: number;
  ip?: string | null;
}

export interface Recorded { id: number; isNew: boolean; hits: number }

/**
 * Addresses are kept as a keyed hash (to count repeats from one place) and a network prefix
 * (to see a pattern), never in full: the people this service protects can be identified by them.
 */
export function hashIp(ip: string): string {
  const key = process.env.LOG_HASH_KEY || process.env.BLIND_INDEX_KEY || "whrdhub-logs";
  return createHmac("sha256", key).update(ip).digest("hex").slice(0, 32);
}

export function ipPrefix(ip: string): string {
  if (!ip || ip === "unknown") return "unknown";
  if (ip === "::1" || ip.startsWith("127.") || ip === "::ffff:127.0.0.1") return "this machine";
  if (ip.includes(".")) {
    const p = ip.replace(/^::ffff:/, "").split(".");
    return p.length === 4 ? `${p[0]}.${p[1]}.x.x` : "unknown";
  }
  const parts = ip.split(":").filter(Boolean);
  return parts.length ? `${parts.slice(0, 3).join(":")}::/48` : "unknown";
}

/** A short, stable identifier for something that may contain personal data (a rate-limit key, an email). */
export function shortHash(value: string): string {
  return createHmac("sha256", process.env.LOG_HASH_KEY || process.env.BLIND_INDEX_KEY || "whrdhub-logs").update(value).digest("hex").slice(0, 16);
}

export async function recordEvent(input: EventInput): Promise<Recorded | null> {
  const ip = input.ip && input.ip !== "unknown" ? input.ip : null;
  try {
    const { data, error } = await createAdminClient().rpc("log_platform_event", {
      p_kind: input.kind,
      p_severity: input.severity,
      p_source: input.source,
      p_message: input.message,
      p_detail: input.detail ?? {},
      p_fingerprint: input.fingerprint ?? null,
      p_ip_hash: ip ? hashIp(ip) : null,
      p_ip_prefix: ip ? ipPrefix(ip) : null,
      p_dedupe_seconds: input.dedupeSeconds ?? 600,
    });
    if (error) throw error;
    const row = (Array.isArray(data) ? data[0] : data) as { id: number; is_new: boolean; hits: number } | null;
    return row ? { id: row.id, isNew: row.is_new, hits: row.hits } : null;
  } catch (e) {
    console.error(`[logs] could not record "${input.message}" (${input.source}):`, (e as Error).message);
    return null;
  }
}
