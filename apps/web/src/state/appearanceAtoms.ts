import { Atom } from "effect/reactivity";
import type { ColorScheme, ResolvedAppearance, ThemeId } from "../lib/themes.ts";

export const COLOR_SCHEME_STORAGE_KEY = "t3-obsidian:color-scheme";
export const LIGHT_THEME_STORAGE_KEY = "t3-obsidian:light-theme";
export const DARK_THEME_STORAGE_KEY = "t3-obsidian:dark-theme";

function isColorScheme(value: string | null): value is ColorScheme {
  return value === "system" || value === "light" || value === "dark";
}

function isThemeId(value: string | null): value is ThemeId {
  return value === "t3-code" || value === "t3-chat";
}

function readStorage(key: string): string | null {
  if (typeof window === "undefined") return null;
  try {
    return window.localStorage.getItem(key);
  } catch {
    return null;
  }
}

function writeStorage(key: string, value: string): void {
  if (typeof window === "undefined") return;
  try {
    window.localStorage.setItem(key, value);
  } catch {
    // Ignore private-mode or quota storage failures.
  }
}

export function readStoredColorScheme(): ColorScheme {
  const stored = readStorage(COLOR_SCHEME_STORAGE_KEY);
  return isColorScheme(stored) ? stored : "system";
}

export function readStoredTheme(key: string): ThemeId {
  const stored = readStorage(key);
  return isThemeId(stored) ? stored : "t3-code";
}

export function readSystemAppearance(): ResolvedAppearance {
  if (typeof window === "undefined" || typeof window.matchMedia !== "function") {
    return "light";
  }
  return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
}

export function applyAppearanceToDocument({
  colorScheme,
  systemAppearance,
  lightTheme,
  darkTheme,
}: {
  readonly colorScheme: ColorScheme;
  readonly systemAppearance: ResolvedAppearance;
  readonly lightTheme: ThemeId;
  readonly darkTheme: ThemeId;
}): void {
  if (typeof document === "undefined") return;
  const resolved: ResolvedAppearance = colorScheme === "system" ? systemAppearance : colorScheme;
  const theme: ThemeId = resolved === "dark" ? darkTheme : lightTheme;
  document.documentElement.dataset.colorScheme = resolved;
  document.documentElement.dataset.theme = theme;
}

export function initAppearanceFromStorage(): void {
  applyAppearanceToDocument({
    colorScheme: readStoredColorScheme(),
    systemAppearance: readSystemAppearance(),
    lightTheme: readStoredTheme(LIGHT_THEME_STORAGE_KEY),
    darkTheme: readStoredTheme(DARK_THEME_STORAGE_KEY),
  });
}

export function createAppearanceStore() {
  const colorSchemeAtom = Atom.make<ColorScheme>(readStoredColorScheme());
  const lightThemeAtom = Atom.make<ThemeId>(readStoredTheme(LIGHT_THEME_STORAGE_KEY));
  const darkThemeAtom = Atom.make<ThemeId>(readStoredTheme(DARK_THEME_STORAGE_KEY));
  const systemAppearanceAtom = Atom.make<ResolvedAppearance>(readSystemAppearance());

  const resolvedAppearanceAtom = Atom.make((get): ResolvedAppearance => {
    const scheme = get(colorSchemeAtom);
    return scheme === "system" ? get(systemAppearanceAtom) : scheme;
  });

  const activeThemeAtom = Atom.make((get): ThemeId => {
    const resolved = get(resolvedAppearanceAtom);
    return resolved === "dark" ? get(darkThemeAtom) : get(lightThemeAtom);
  });

  // Syncs resolved color scheme and active theme onto <html> without useEffect.
  const appearanceSyncAtom = Atom.make((get) => {
    applyAppearanceToDocument({
      colorScheme: get(colorSchemeAtom),
      systemAppearance: get(systemAppearanceAtom),
      lightTheme: get(lightThemeAtom),
      darkTheme: get(darkThemeAtom),
    });
  });

  const systemAppearanceListenerAtom = Atom.make((get) => {
    if (typeof window === "undefined" || typeof window.matchMedia !== "function") return;
    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const handleChange = (event: MediaQueryListEvent) => {
      get.registry.set(systemAppearanceAtom, event.matches ? "dark" : "light");
    };
    media.addEventListener("change", handleChange);
    get.addFinalizer(() => {
      media.removeEventListener("change", handleChange);
    });
  });

  const setColorSchemeAtom = Atom.fnSync((next: ColorScheme, get) => {
    writeStorage(COLOR_SCHEME_STORAGE_KEY, next);
    get.set(colorSchemeAtom, next);
  });

  const setLightThemeAtom = Atom.fnSync((next: ThemeId, get) => {
    writeStorage(LIGHT_THEME_STORAGE_KEY, next);
    get.set(lightThemeAtom, next);
  });

  const setDarkThemeAtom = Atom.fnSync((next: ThemeId, get) => {
    writeStorage(DARK_THEME_STORAGE_KEY, next);
    get.set(darkThemeAtom, next);
  });

  const setThemeForBothAtom = Atom.fnSync((next: ThemeId, get) => {
    writeStorage(LIGHT_THEME_STORAGE_KEY, next);
    writeStorage(DARK_THEME_STORAGE_KEY, next);
    get.set(lightThemeAtom, next);
    get.set(darkThemeAtom, next);
  });

  return {
    colorSchemeAtom,
    lightThemeAtom,
    darkThemeAtom,
    systemAppearanceAtom,
    resolvedAppearanceAtom,
    activeThemeAtom,
    appearanceSyncAtom,
    systemAppearanceListenerAtom,
    setColorSchemeAtom,
    setLightThemeAtom,
    setDarkThemeAtom,
    setThemeForBothAtom,
  };
}

export type AppearanceStore = ReturnType<typeof createAppearanceStore>;

export const defaultAppearanceStore = createAppearanceStore();
