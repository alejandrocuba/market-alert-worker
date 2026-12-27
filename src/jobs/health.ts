import { sendNtfyNotification } from "../ntfy";
import { getHealthState, putHealthState, type HealthJob } from "../storage";
import type { AppConfig } from "../types";

export interface HealthOutcomeInput {
  kv: KVNamespace;
  config: AppConfig;
  hadFailure: boolean;
  lastError: string | null;
  todayNyDate: string;
  nowMs: number;
  job: HealthJob;
  fetchFn: typeof fetch;
}

/**
 * Shared healthcheck tracker isolated per job (intraday vs daily_sync).
 * Sends a single daily degraded alert once consecutiveFailures reaches the configured threshold,
 * always persists updated health state even if ntfy fails, and resets on recovery.
 */
export async function recordHealthOutcome(input: HealthOutcomeInput): Promise<boolean> {
  const { kv, config, hadFailure, lastError, todayNyDate, nowMs, job, fetchFn } = input;
  const health = await getHealthState(kv, job);

  if (hadFailure) {
    const nextFailures = health.consecutiveFailures + 1;
    let lastDegradedAlertDate = health.lastDegradedAlertDate;
    let degradedAlertSent = false;

    if (nextFailures >= config.healthFailureThreshold && lastDegradedAlertDate !== todayNyDate) {
      const label = config.tickers.join("/");
      const jobLabel = job === "daily_sync" ? " (sync diario)" : "";
      try {
        degradedAlertSent = await sendNtfyNotification(
          config,
          {
            title: `Monitor ${label} degradado: revisar API/logs`,
            body: `Fallos consecutivos${jobLabel}: ${nextFailures}. Último error: ${lastError ?? "desconocido"}`,
            priority: "high",
            tags: "wrench,warning",
          },
          fetchFn,
        );
        if (degradedAlertSent || !config.ntfyTopic) {
          lastDegradedAlertDate = todayNyDate;
        }
      } catch (error) {
        console.error(
          JSON.stringify({
            event: "ntfy_degraded_alert_failed",
            job,
            error: error instanceof Error ? error.message : String(error),
          }),
        );
      }
    }

    await putHealthState(kv, job, {
      consecutiveFailures: nextFailures,
      lastFailureAt: new Date(nowMs).toISOString(),
      lastError,
      lastDegradedAlertDate,
    });

    return degradedAlertSent;
  }

  if (health.consecutiveFailures > 0) {
    await putHealthState(kv, job, {
      ...health,
      consecutiveFailures: 0,
      lastError: null,
    });
  }

  return false;
}
