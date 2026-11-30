"use server";

import { revalidatePath } from "next/cache";
import { getCurrentUser } from "@/lib/current-user";
import { createAdminClient } from "@/lib/supabase/admin";
import { runAndRecordChecks } from "@/lib/monitoring/health";
import { detectAttacks } from "@/lib/monitoring/detect";

/** Platform logs are for Hub super administrators only; every action re-checks. */
async function requireSuperAdmin() {
  const user = await getCurrentUser();
  return user?.profile?.is_hub_admin ? user : null;
}

export async function runChecksNow(): Promise<{ ok?: true; error?: string }> {
  const user = await requireSuperAdmin();
  if (!user) return { error: "Only Hub super administrators can run the checks." };
  await runAndRecordChecks("manual");
  await detectAttacks();
  revalidatePath("/hub/logs");
  return { ok: true };
}

export async function resolveEvent(id: number): Promise<{ ok?: true; error?: string }> {
  const user = await requireSuperAdmin();
  if (!user) return { error: "Only Hub super administrators can resolve events." };
  const { error } = await createAdminClient()
    .from("platform_events")
    .update({ resolved_at: new Date().toISOString(), resolved_by: user.id })
    .eq("id", id)
    .is("resolved_at", null);
  if (error) return { error: error.message };
  revalidatePath("/hub/logs");
  return { ok: true };
}
