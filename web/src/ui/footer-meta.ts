import type { SnapshotV1 } from "@market-alerts/core";

function formatRelativeTime(isoDate: string): string {
  const diffMs = Date.now() - Date.parse(isoDate);
  if (!Number.isFinite(diffMs) || diffMs < 0) return "";
  const hours = Math.floor(diffMs / 3_600_000);
  if (hours < 1) return "(just now)";
  if (hours < 24) return `(${hours}h ago)`;
  const days = Math.floor(hours / 24);
  return `(${days}d ago)`;
}

export function updateFooterMetadata(options: {
  copyrightYearEl: HTMLElement | null;
  updatedTimeEl: HTMLTimeElement | null;
  freshnessRelativeEl: HTMLElement | null;
  infoDetailEl: HTMLElement | null;
  snapshot: SnapshotV1;
}): void {
  const { copyrightYearEl, updatedTimeEl, freshnessRelativeEl, infoDetailEl, snapshot } = options;

  if (copyrightYearEl) {
    copyrightYearEl.textContent = String(new Date().getFullYear());
  }

  if (updatedTimeEl) {
    updatedTimeEl.dateTime = snapshot.generatedAt;
    updatedTimeEl.textContent = new Date(snapshot.generatedAt).toLocaleDateString("en-US", {
      year: "numeric",
      month: "short",
      day: "numeric",
      timeZone: "UTC",
    });
  }

  if (freshnessRelativeEl) {
    freshnessRelativeEl.textContent = formatRelativeTime(snapshot.generatedAt);
  }

  if (infoDetailEl) {
    const providerLabel = snapshot.source === "twelvedata" ? "Twelve Data" : "Yahoo Finance";
    infoDetailEl.textContent = `Consolidated EOD closes from ${providerLabel}. Indicators use Wilder RSI(14), 60-day & 252-day rolling highs, and 200-day SMA. Production alerts run via a cron-only Cloudflare Worker.`;
  }
}
