import { validateSnapshot, type SnapshotV1 } from "@market-alerts/core";

/**
 * Fetches and validates the sanitized public market snapshot.
 */
export async function fetchMarketSnapshot(
  url = "./data/snapshot.json",
  fetchFn: typeof fetch = fetch,
): Promise<SnapshotV1> {
  const response = await fetchFn(url, {
    headers: { Accept: "application/json" },
  });
  if (!response.ok) {
    throw new Error(`Unable to load market snapshot (HTTP ${response.status}).`);
  }
  const raw: unknown = await response.json();
  return validateSnapshot(raw);
}
