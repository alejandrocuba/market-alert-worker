import { sendNtfyNotification } from "../ntfy";
import { getHealthState, putHealthState } from "../storage";
import type { AppConfig } from "../types";

export interface HealthOutcomeInput {
  kv: KVNamespace;
  config: AppConfig;
  hadFailure: boolean;
  lastError: string | null;
  todayNyDate: string;
  nowMs: number;
  job: "intraday" | "daily_sync";
  fetchFn: typeof fetch;
}

/**
 * Shared healthcheck tracker for intraday and daily sync jobs.
 * Sends a single daily degraded alert once consecutiveFailures reaches the configured threshold,
 * and resets the counter on the first fully successful run.
 */
export async function recordHealthOutcome(input: HealthOutcomeInput): Promise<boolean> {
  const { kv, config, hadFailure, lastError, todayNyDate, nowMs, job, fetchFn } = input;
  const health = await getHealthState(kv);

  if (hadFailure) {
    const nextFailures = health.consecutiveFailures + 1;
    let lastDegradedAlertDate = health.lastDegradedAlertDate;
    let degradedAlertSent = false;

    if (nextFailures >= config.healthFailureThreshold && lastDegradedAlertDate !== todayNyDate) {
      const label = config.tickers.join("/");
      const jobLabel = job === "daily_sync" ? " (sync diario)" : "";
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
    }

    await putHealthState(kv, {
      consecutiveFailures: nextFailures,
      lastFailureAt: new Date(nowMs).toISOString(),
      lastError,
      lastDegradedAlertDate,
    });

    return degradedAlertSent;
  }

  if (health.consecutiveFailures > 0) {
    await putHealthState(kv, {
      ...health,
      consecutiveFailures: 0,
      lastError: null,
    });
  }

  return false;
}
