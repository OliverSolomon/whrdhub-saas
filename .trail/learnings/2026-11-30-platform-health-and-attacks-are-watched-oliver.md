---
title: Platform health and attacks are watched from outside the site every 10 minutes and logged in one table that folds repeats together
author: Oliver
date: 2026-11-30
branch: feat/word-editor-stories
cost: { minutes: 16, tokens: 266499 }
id: l-834cb164
scope: repo
status: active
src: agent
touches:
  - ".github/workflows/wordcraft-update.yml"
  - app/actions/content.ts
  - "app/blog/[slug]/page.tsx"
  - components/blog/word-story-view.tsx
  - components/composer.tsx
  - components/editor/rich-text.tsx
  - components/editor/story-body.tsx
  - components/editor/story-editor.tsx
  - components/editor/word-story-dialog.tsx
  - components/hub/content-editor.tsx
---

## Decided
- A chapter is optional for everyone. Onboarding defaults to "Not now" and the county is optional; every signed-in account gets a "Join a chapter" / "Your chapter" sidebar item (/dashboard/network/join). Posting still needs an approved membership.
- Platform logs (/hub/logs) are for profiles.is_hub_admin only. One table, platform_events, holds outages, security signals and server errors. Repeats of one fingerprint within a window add to `hits` on one row, so a flood cannot flood the table. platform_service_status is the status board. Migration 026 was applied to Neon main on 30 Nov 2026 and the Data API schema refreshed.
- The scheduled checks run from GitHub Actions (.github/workflows/uptime.yml, every 10 minutes, calling /api/cron/monitor with CRON_SECRET). A check running on the platform cannot report the platform being down, and Vercel's Hobby cron runs only daily (vercel.json keeps a daily fallback).
- Security signals: failed sign-ins, rate-limit denials (key prefix only; keys can hold emails), scanner probes refused in proxy.ts, CSP violation reports (report-uri /api/logs/csp), and server errors via instrumentation.ts onRequestError. Addresses are stored as an HMAC plus a network prefix, never in full.
- Attack rules live in lib/monitoring/detect.ts (15-minute window). An attack alerts all Hub super admins once per hour per rule: notification, push and email.

## Tried and ruled out
- Testing attack detection end to end on production: it would alert every real Hub admin by email. The rules were checked by reading only.

## Watch out
- Old test accounts (TEST_ACCOUNTS.md) cannot sign in since Neon Auth (passwords were not carried). For signed-in checks a throwaway account was made, made super admin, then deleted (legacy_auth.users and neon_auth."user").
- Needed before the outside watch works: CRON_SECRET on Vercel, the same value as a CRON_SECRET repository secret, and a HUB_URL repository variable. Optional: MONITORING_ALERT_EMAILS, LOG_HASH_KEY.
- The first call right after the schema refresh answered "not allowed" once (the server account's token was being fetched); later calls worked.
- The `react-hooks/purity` lint rule flags Date.now() in server components; use a module-level helper.
