import type { AlertCandidate, AppConfig, NtfyPriority } from "./types";

export interface NtfyPayload {
  title: string;
  body: string;
  priority: NtfyPriority;
  tags?: string;
}

function formatSignedPct(value: number): string {
  const sign = value > 0 ? "+" : "";
  return `${sign}${value.toFixed(1)}%`;
}

/**
 * Formats one or more triggered ticker alerts into a single grouped ntfy notification.
 */
export function formatGroupedMarketAlert(alerts: AlertCandidate[]): NtfyPayload {
  const symbols = alerts.map((a) => a.symbol).join(", ");
  const priority: NtfyPriority = alerts.some((a) => a.priority === "urgent") ? "urgent" : "high";
  const body = alerts
    .map(
      (a) =>
        `${a.symbol}: ${formatSignedPct(a.dailyChangePct)} hoy | DD60 ${formatSignedPct(a.drawdownPct)} | DD52w ${formatSignedPct(a.drawdown252Pct)} | RSI ${a.rsi14.toFixed(1)} | SMA200: ${a.sma200Trend ?? "N/A"}`,
    )
    .join("\n");

  return {
    title: `Alerta Mercado: ${symbols}`,
    body,
    priority,
    tags: priority === "urgent" ? "rotating_light,chart_with_downwards_trend" : "warning,chart_with_downwards_trend",
  };
}

/**
 * Sends a notification to the configured private ntfy topic.
 */
export async function sendNtfyNotification(
  config: AppConfig,
  payload: NtfyPayload,
  fetchFn: typeof fetch = fetch,
): Promise<boolean> {
  if (!config.ntfyTopic) {
    console.warn(
      JSON.stringify({
        event: "ntfy_skipped_no_topic",
        title: payload.title,
        priority: payload.priority,
      }),
    );
    return false;
  }

  const url = `${config.ntfyBaseUrl}/${encodeURIComponent(config.ntfyTopic)}`;
  const headers: Record<string, string> = {
    Title: payload.title,
    Priority: payload.priority,
    "Content-Type": "text/plain; charset=utf-8",
  };
  if (payload.tags) {
    headers.Tags = payload.tags;
  }

  let response: Response;
  try {
    response = await fetchFn(url, {
      method: "POST",
      headers,
      body: payload.body,
      signal: AbortSignal.timeout(10_000),
    });
  } catch (error) {
    // Sanitize network errors so the private ntfy topic in `url` never leaks to logs.
    const rawMessage = error instanceof Error ? error.message : "network error";
    const sanitized = rawMessage.split(config.ntfyTopic).join("[REDACTED]").split(encodeURIComponent(config.ntfyTopic)).join("[REDACTED]");
    throw new Error(`ntfy request failed while sending "${payload.title}": ${sanitized}`);
  }

  if (!response.ok) {
    throw new Error(`ntfy HTTP ${response.status} while sending "${payload.title}"`);
  }

  console.log(
    JSON.stringify({
      event: "ntfy_sent",
      title: payload.title,
      priority: payload.priority,
    }),
  );
  return true;
}
