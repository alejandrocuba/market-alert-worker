import { validateSimulatorConfig, type SimulatorConfig } from "@market-alerts/core";

const MAX_CONFIG_FILE_BYTES = 64 * 1024;

/**
 * Triggers a browser download of the current simulator threshold configuration.
 */
export function exportConfigToJson(config: SimulatorConfig): void {
  const sanitized = validateSimulatorConfig(config);
  const blob = new Blob([`${JSON.stringify(sanitized, null, 2)}\n`], {
    type: "application/json",
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement("a");
  link.href = url;
  link.download = "market-alerts-config.json";
  document.body.append(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

async function readFileText(file: File): Promise<string> {
  if (typeof file.text === "function") {
    return file.text();
  }
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result ?? ""));
    reader.onerror = () => reject(new Error("Unable to read configuration file."));
    reader.readAsText(file);
  });
}

/**
 * Parses and strictly validates a user-uploaded simulator JSON file.
 */
export async function importConfigFromFile(file: File): Promise<SimulatorConfig> {
  if (file.size > MAX_CONFIG_FILE_BYTES) {
    throw new Error("Configuration file exceeds the 64 KB limit.");
  }
  const text = await readFileText(file);
  let parsed: unknown;
  try {
    parsed = JSON.parse(text);
  } catch {
    throw new Error("Invalid JSON syntax in configuration file.");
  }
  return validateSimulatorConfig(parsed);
}
