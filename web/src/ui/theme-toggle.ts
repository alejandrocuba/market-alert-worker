import type { AppStore, ThemeMode } from "../state/store";

const STORAGE_KEY = "market-alerts-theme";

export function readStoredTheme(): ThemeMode {
  try {
    const value = localStorage.getItem(STORAGE_KEY);
    return value === "light" || value === "dark" ? value : "dark";
  } catch {
    return "dark";
  }
}

export function applyTheme(theme: ThemeMode): ThemeMode {
  const normalized: ThemeMode = theme === "light" ? "light" : "dark";
  const meta = document.querySelector('meta[name="color-scheme"]');
  if (meta) meta.setAttribute("content", normalized);
  document.documentElement.dataset.theme = normalized;
  return normalized;
}

export function mountThemeToggle(options: {
  buttonEl: HTMLButtonElement;
  announcerEl: HTMLElement | null;
  store: AppStore;
}): { destroy(): void } {
  const { buttonEl, announcerEl, store } = options;

  function setAndPersist(nextTheme: ThemeMode): void {
    const applied = applyTheme(nextTheme);
    try {
      localStorage.setItem(STORAGE_KEY, applied);
    } catch {
      // Ignore blocked site storage
    }
    buttonEl.setAttribute(
      "aria-label",
      applied === "dark" ? "Switch to light mode" : "Switch to dark mode",
    );
    store.setTheme(applied);
    if (announcerEl) {
      announcerEl.textContent = applied === "dark" ? "Dark mode enabled." : "Light mode enabled.";
    }
  }

  function handleClick(): void {
    const current = store.getState().theme;
    setAndPersist(current === "dark" ? "light" : "dark");
  }

  function handleStorage(event: StorageEvent): void {
    if (event.key !== STORAGE_KEY) return;
    const synced: ThemeMode = event.newValue === "light" ? "light" : "dark";
    applyTheme(synced);
    store.setTheme(synced);
  }

  const initial = applyTheme(readStoredTheme());
  buttonEl.setAttribute(
    "aria-label",
    initial === "dark" ? "Switch to light mode" : "Switch to dark mode",
  );
  store.setTheme(initial);

  buttonEl.addEventListener("click", handleClick);
  window.addEventListener("storage", handleStorage);

  return {
    destroy() {
      buttonEl.removeEventListener("click", handleClick);
      window.removeEventListener("storage", handleStorage);
    },
  };
}
