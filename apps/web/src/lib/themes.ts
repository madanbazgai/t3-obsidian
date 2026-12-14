export type ColorScheme = "system" | "light" | "dark";
export type ResolvedAppearance = "light" | "dark";
export type ThemeId = "t3-code" | "t3-chat";

export interface ThemePreviewPalette {
  readonly sidebar: string;
  readonly canvas: string;
  readonly surface: string;
  readonly accentSurface: string;
  readonly accent: string;
  readonly messageSurface: string;
  readonly messageAction: string;
}

export interface ThemeOption {
  readonly id: ThemeId;
  readonly label: string;
  readonly previews: Readonly<Record<ResolvedAppearance, ThemePreviewPalette>>;
}

export const THEME_BY_ID: Readonly<Record<ThemeId, ThemeOption>> = {
  "t3-code": {
    id: "t3-code",
    label: "T3 Code",
    previews: {
      light: {
        sidebar: "#fafafa",
        canvas: "#fcfcfc",
        surface: "#ffffff",
        accentSurface: "#f4f4f5",
        accent: "#f4f4f5",
        messageSurface: "#e4e4e7",
        messageAction: "#4f46e5",
      },
      dark: {
        sidebar: "#0f0f10",
        canvas: "#0a0a0a",
        surface: "#121212",
        accentSurface: "#27272a",
        accent: "#1c1c1f",
        messageSurface: "#27272a",
        messageAction: "#8b9cff",
      },
    },
  },
  "t3-chat": {
    id: "t3-chat",
    label: "T3 Chat",
    previews: {
      light: {
        sidebar: "oklch(0.928886 0.031178 322.592)",
        canvas: "oklch(0.982446 0.010114 325.653)",
        surface: "oklch(0.971835 0.012884 321.894)",
        accentSurface: "oklch(0.939552 0.024286 321.664)",
        accent: "oklch(0.591646 0.217985 0.584)",
        messageSurface: "oklch(0.926746 0.037898 332.6)",
        messageAction: "oklch(0.591646 0.217985 0.584)",
      },
      dark: {
        sidebar: "oklch(0.185778 0.019368 322.159)",
        canvas: "oklch(0.22813 0.020366 307.469)",
        surface: "oklch(0.267101 0.02016 311.799)",
        accentSurface: "oklch(0.364912 0.050794 308.491)",
        accent: "oklch(0.460685 0.185347 4.099)",
        messageSurface: "oklch(0.273791 0.025541 309.079)",
        messageAction: "oklch(0.460685 0.185347 4.099)",
      },
    },
  },
};

export const THEME_OPTIONS: readonly ThemeOption[] = [
  THEME_BY_ID["t3-code"],
  THEME_BY_ID["t3-chat"],
];

export const THEME_ORB_RENDER_SPECS = {
  light: {
    baseTarget: "#ffffff",
    baseWeight: 0.8,
    accent: {
      center: [0.72, 0.22] as const,
      middleOffset: 0.28,
      middleOpacity: 0.72,
      endOffset: 0.58,
    },
    action: {
      center: [0.18, 0.82] as const,
      startOpacity: 0.45,
      endOffset: 0.55,
    },
    scale: 1.1,
    blurPx: 3,
  },
  dark: {
    baseTarget: "#09090b",
    baseWeight: 0.8,
    accent: {
      center: [0.28, 0.78] as const,
      middleOffset: 0.28,
      middleOpacity: 0.62,
      endOffset: 0.58,
    },
    action: {
      center: [0.82, 0.18] as const,
      startOpacity: 0.45,
      endOffset: 0.55,
    },
    scale: 1.1,
    blurPx: 3,
  },
} as const;

export function getThemePreviewPalette(
  themeId: ThemeId,
  mode: ResolvedAppearance,
): ThemePreviewPalette {
  return THEME_BY_ID[themeId].previews[mode];
}
