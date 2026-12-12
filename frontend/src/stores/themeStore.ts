import { create } from "zustand";

type Theme = "light" | "dark";
const storageKey = "automat-theme";

function readTheme(): Theme {
  try {
    return window.localStorage.getItem(storageKey) === "dark"
      ? "dark"
      : "light";
  } catch {
    return "light";
  }
}

function applyTheme(theme: Theme) {
  document.documentElement.classList.toggle("dark", theme === "dark");
}

const initialTheme = readTheme();
applyTheme(initialTheme);

export const useThemeStore = create<{
  theme: Theme;
  toggleTheme: () => void;
}>((set, get) => ({
  theme: initialTheme,
  toggleTheme: () => {
    const theme = get().theme === "light" ? "dark" : "light";
    applyTheme(theme);
    set({ theme });
    try {
      window.localStorage.setItem(storageKey, theme);
    } catch {
      // Keep the current session usable when browser storage is disabled.
    }
  },
}));
