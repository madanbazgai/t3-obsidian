"use client";

import { Button } from "@ui-sdk/react/button";
import {
  Dialog,
  DialogBackdrop,
  DialogClose,
  DialogContent,
  DialogTitle,
  type DialogController,
} from "@ui-sdk/react/dialog";
import { KeyboardIcon, MoonIcon, PaletteIcon, SunIcon, XIcon } from "lucide-react";
import { useState, type CSSProperties } from "react";
import {
  APP_KEYBINDINGS,
  KEYBINDING_CATEGORIES,
  formatKeybindingParts,
} from "../lib/keybindings.ts";
import {
  THEME_OPTIONS,
  THEME_ORB_RENDER_SPECS,
  getThemePreviewPalette,
  type ColorScheme,
  type ResolvedAppearance,
  type ThemeId,
  type ThemePreviewPalette,
} from "../lib/themes.ts";
import { cn } from "../lib/cn.ts";

type SettingsSectionId = "appearance" | "keybindings";

const SETTINGS_SECTIONS: ReadonlyArray<{
  readonly id: SettingsSectionId;
  readonly label: string;
}> = [
  { id: "appearance", label: "Appearance" },
  { id: "keybindings", label: "Keybindings" },
];

interface SettingsDialogProps {
  readonly controller: DialogController;
  readonly open: boolean;
  readonly onOpenChange: (open: boolean) => void;
  readonly colorScheme: ColorScheme;
  readonly lightTheme: ThemeId;
  readonly darkTheme: ThemeId;
  readonly onColorSchemeChange: (next: ColorScheme) => void;
  readonly onLightThemeChange: (next: ThemeId) => void;
  readonly onDarkThemeChange: (next: ThemeId) => void;
  readonly onThemeChange: (next: ThemeId) => void;
}

const COLOR_SCHEME_OPTIONS: ReadonlyArray<{ readonly value: ColorScheme; readonly label: string }> =
  [
    { value: "system", label: "System" },
    { value: "light", label: "Light" },
    { value: "dark", label: "Dark" },
  ];

function WireframePane({
  palette,
  clip,
}: {
  readonly palette: ThemePreviewPalette;
  readonly clip?: "left" | "right";
}) {
  const line = "rgb(127 127 127 / 0.25)";
  return (
    <span
      className="absolute inset-0"
      style={
        clip === undefined
          ? undefined
          : {
              clipPath:
                clip === "left"
                  ? "polygon(0 0, calc(50% - 1px) 0, calc(50% - 1px) 100%, 0 100%)"
                  : "polygon(calc(50% + 1px) 0, 100% 0, 100% 100%, calc(50% + 1px) 100%)",
            }
      }
    >
      <span className="absolute inset-0" style={{ backgroundColor: palette.canvas }} />
      <span
        className="absolute inset-y-0 left-0 w-[22%]"
        style={{ backgroundColor: palette.sidebar, boxShadow: `inset -1px 0 0 ${line}` }}
      />
      <span
        className="absolute top-[8%] left-[3%] h-[8%] w-[16%] rounded-md"
        style={{ backgroundColor: palette.surface, boxShadow: `inset 0 0 0 1px ${line}` }}
      />
      <span
        className="absolute top-[22%] left-[3%] h-[7%] w-[16%] rounded-md"
        style={{ backgroundColor: palette.accentSurface }}
      />
      <span
        className="absolute top-[32%] left-[3%] h-[7%] w-[16%] rounded-md"
        style={{ backgroundColor: palette.messageSurface, opacity: 0.7 }}
      />
      <span
        className="absolute top-[42%] left-[3%] h-[7%] w-[16%] rounded-md"
        style={{ backgroundColor: palette.messageSurface, opacity: 0.5 }}
      />

      <span
        className="absolute top-[11%] right-[28%] h-[9%] w-[24%] rounded-lg"
        style={{ backgroundColor: palette.messageSurface }}
      />
      <span
        className="absolute top-[28%] left-[27%] h-[5%] w-[34%] rounded-sm"
        style={{ backgroundColor: line }}
      />
      <span
        className="absolute top-[38%] left-[27%] h-[5%] w-[26%] rounded-sm"
        style={{ backgroundColor: line }}
      />

      <span
        className="absolute right-[6%] bottom-[8%] left-[26%] flex h-[15%] items-center justify-between rounded-md px-1"
        style={{
          backgroundColor: palette.surface,
          boxShadow: `inset 0 0 0 1px ${line}`,
        }}
      >
        <span
          className="block h-[26%] w-[34%] rounded-full"
          style={{ backgroundColor: line, opacity: 0.7 }}
        />
        <span
          className="block aspect-square h-[58%] rounded-full"
          style={{ backgroundColor: palette.messageAction }}
        />
      </span>

      <span
        className="absolute top-[8%] right-[5%] h-[46%] w-[20%] rounded-lg"
        style={{
          backgroundColor: palette.surface,
          boxShadow: `inset 0 0 0 1px ${line}, 0 2px 5px rgb(0 0 0 / 0.14)`,
        }}
      >
        {[0, 1, 2].map((row) => (
          <span
            key={row}
            className="absolute right-[11%] left-[11%] flex items-center gap-1"
            style={{ top: `${10 + row * 30}%`, height: "20%" }}
          >
            <span
              className="block aspect-square h-[26%] rounded-full"
              style={{
                backgroundColor:
                  row === 0 ? "#34d399" : row === 1 ? palette.messageAction : "#fbbf24",
                opacity: 0.55,
              }}
            />
            <span className="block h-[30%] w-[52%] rounded-sm" style={{ backgroundColor: line }} />
          </span>
        ))}
      </span>
    </span>
  );
}

function ColorSchemeWireframe({
  mode,
  lightPalette,
  darkPalette,
}: {
  readonly mode: ColorScheme;
  readonly lightPalette: ThemePreviewPalette;
  readonly darkPalette: ThemePreviewPalette;
}) {
  return (
    <span
      aria-hidden="true"
      className="relative block h-[8.75rem] w-full overflow-hidden rounded-lg border border-[var(--ui-border)]"
    >
      {mode === "system" ? (
        <>
          <WireframePane clip="left" palette={lightPalette} />
          <WireframePane clip="right" palette={darkPalette} />
        </>
      ) : (
        <WireframePane palette={mode === "dark" ? darkPalette : lightPalette} />
      )}
    </span>
  );
}

function getThemeOrbStyle(palette: ThemePreviewPalette, mode: ResolvedAppearance): CSSProperties {
  const spec = THEME_ORB_RENDER_SPECS[mode];
  const modeBase = `color-mix(in oklab, ${palette.canvas} ${spec.baseWeight * 100}%, ${spec.baseTarget})`;
  const accentPosition = `${spec.accent.center[0] * 100}% ${spec.accent.center[1] * 100}%`;
  const actionPosition = `${spec.action.center[0] * 100}% ${spec.action.center[1] * 100}%`;
  return {
    backgroundColor: modeBase,
    backgroundImage: [
      `radial-gradient(circle at ${accentPosition} in oklab, ${palette.accent} 0%, color-mix(in oklab, ${palette.accent} ${spec.accent.middleOpacity * 100}%, transparent) ${spec.accent.middleOffset * 100}%, transparent ${spec.accent.endOffset * 100}%)`,
      `radial-gradient(circle at ${actionPosition} in oklab, color-mix(in oklab, ${palette.messageAction} ${spec.action.startOpacity * 100}%, transparent) 0%, transparent ${spec.action.endOffset * 100}%)`,
    ].join(", "),
  };
}

function ThemeOrb({
  palette,
  mode,
}: {
  readonly palette: ThemePreviewPalette;
  readonly mode: ResolvedAppearance;
}) {
  const edgeShadow =
    mode === "dark"
      ? "inset 0 0 0 1px rgb(255 255 255 / 0.14), 0 1px 2px rgb(0 0 0 / 0.18)"
      : "inset 0 0 0 1px rgb(0 0 0 / 0.10), 0 1px 2px rgb(0 0 0 / 0.08)";
  const spec = THEME_ORB_RENDER_SPECS[mode];
  return (
    <span
      aria-hidden="true"
      className="relative block size-14 shrink-0 overflow-hidden rounded-full border-2 border-[var(--vault-surface-bg)]"
      style={{ boxShadow: edgeShadow }}
    >
      <span
        className="absolute inset-0 rounded-full"
        style={{
          ...getThemeOrbStyle(palette, mode),
          filter: `blur(${spec.blurPx}px)`,
          transform: `scale(${spec.scale})`,
        }}
      />
    </span>
  );
}

export function SettingsDialog({
  controller,
  open,
  onOpenChange,
  colorScheme,
  lightTheme,
  darkTheme,
  onColorSchemeChange,
  onLightThemeChange,
  onDarkThemeChange,
  onThemeChange,
}: SettingsDialogProps) {
  const [activeSection, setActiveSection] = useState<SettingsSectionId>("appearance");
  const lightPalette = getThemePreviewPalette(lightTheme, "light");
  const darkPalette = getThemePreviewPalette(darkTheme, "dark");
  const activeSectionLabel = activeSection === "keybindings" ? "Keybindings" : "Appearance";

  return (
    <Dialog controller={controller} open={open} onOpenChange={onOpenChange}>
      <DialogBackdrop />
      <DialogContent className="settings-dialog-content">
        <div className="flex h-full min-h-0 w-full">
          <nav
            aria-label="Settings sections"
            className="flex w-60 shrink-0 flex-col gap-1 border-r border-[var(--ui-border)] bg-[var(--vault-sidebar-bg)] p-3"
          >
            {SETTINGS_SECTIONS.map((section) => {
              const isActive = activeSection === section.id;
              return (
                <Button
                  key={section.id}
                  aria-current={isActive ? "page" : undefined}
                  onClick={() => setActiveSection(section.id)}
                  className={cn(
                    "flex h-9 w-full items-center justify-start gap-2.5 rounded-lg border px-3 text-sm font-medium shadow-none focus-visible:outline-2 focus-visible:outline-offset-2",
                    isActive
                      ? "border-[var(--vault-ring)] bg-[var(--vault-card-bg)] text-[var(--ui-foreground)] shadow-xs"
                      : "border-transparent bg-transparent text-[var(--ui-muted-foreground)] hover:bg-[var(--ui-muted)]/70 hover:text-[var(--ui-foreground)]",
                  )}
                >
                  {section.id === "appearance" ? (
                    <PaletteIcon
                      className={cn("size-4 shrink-0", isActive && "text-[var(--vault-accent)]")}
                      aria-hidden="true"
                    />
                  ) : (
                    <KeyboardIcon
                      className={cn("size-4 shrink-0", isActive && "text-[var(--vault-accent)]")}
                      aria-hidden="true"
                    />
                  )}
                  <span>{section.label}</span>
                </Button>
              );
            })}
          </nav>

          <div className="flex min-h-0 min-w-0 flex-1 flex-col bg-[var(--vault-surface-bg)]">
            <header className="flex h-12 shrink-0 items-center justify-between border-b border-[var(--ui-border)] px-6">
              <DialogTitle className="flex items-center gap-2 text-sm font-medium text-[var(--ui-foreground)]">
                <span className="font-normal text-[var(--ui-muted-foreground)]">Settings</span>
                <span aria-hidden="true" className="text-[var(--ui-muted-foreground)]">
                  /
                </span>
                <span>{activeSectionLabel}</span>
              </DialogTitle>
              <DialogClose
                aria-label="Close settings"
                className="flex h-7 w-7 items-center justify-center rounded-md border-0 bg-transparent p-0 text-[var(--ui-muted-foreground)] shadow-none hover:bg-[var(--ui-muted)] hover:text-[var(--ui-foreground)]"
              >
                <XIcon className="size-4" aria-hidden="true" />
              </DialogClose>
            </header>

            <div className="min-h-0 flex-1 overflow-y-auto px-10 py-8">
              <div className="mx-auto flex max-w-[52rem] flex-col gap-8">
                {activeSection === "appearance" ? (
                  <>
                    <section aria-labelledby="settings-color-scheme-heading">
                      <h3
                        id="settings-color-scheme-heading"
                        className="mb-3 text-sm font-semibold text-[var(--ui-foreground)]"
                      >
                        Color scheme
                      </h3>
                      <div
                        role="group"
                        aria-label="Color scheme"
                        className="grid w-full grid-cols-3 gap-3"
                      >
                        {COLOR_SCHEME_OPTIONS.map((option) => {
                          const isActive = colorScheme === option.value;
                          return (
                            <Button
                              key={option.value}
                              aria-pressed={isActive}
                              onClick={() => onColorSchemeChange(option.value)}
                              className={cn(
                                "settings-scheme relative isolate flex h-auto w-full flex-col items-stretch gap-2 rounded-xl border p-2 shadow-none focus-visible:outline-2 focus-visible:outline-offset-2",
                                isActive
                                  ? "border-transparent bg-[var(--vault-accent-soft)] ring-2 ring-[var(--vault-ring)] ring-inset"
                                  : "border-[var(--ui-border)] bg-[var(--vault-card-bg)]",
                              )}
                            >
                              <ColorSchemeWireframe
                                mode={option.value}
                                lightPalette={lightPalette}
                                darkPalette={darkPalette}
                              />
                              <span
                                className={cn(
                                  "flex items-center justify-center text-xs font-medium",
                                  isActive
                                    ? "text-[var(--ui-foreground)]"
                                    : "text-[var(--ui-muted-foreground)]",
                                )}
                              >
                                {option.label}
                              </span>
                            </Button>
                          );
                        })}
                      </div>
                    </section>

                    <section aria-labelledby="settings-themes-heading">
                      <h3
                        id="settings-themes-heading"
                        className="mb-3 text-sm font-semibold text-[var(--ui-foreground)]"
                      >
                        Themes
                      </h3>
                      <div className="grid w-full grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3">
                        {THEME_OPTIONS.map((themeOption) => {
                          const isLightActive = lightTheme === themeOption.id;
                          const isDarkActive = darkTheme === themeOption.id;
                          return (
                            <div
                              key={themeOption.id}
                              onClick={() => onThemeChange(themeOption.id)}
                              className="cursor-pointer overflow-hidden rounded-xl border border-[var(--ui-border)] bg-[var(--vault-card-bg)] transition-colors hover:bg-[var(--ui-muted)]/60"
                            >
                              <div className="flex min-h-20 items-center justify-center gap-3 px-4 pt-3.5 pb-1">
                                {(["light", "dark"] as const).map((mode) => {
                                  const isPicked = mode === "light" ? isLightActive : isDarkActive;
                                  return (
                                    <Button
                                      key={mode}
                                      aria-label={
                                        mode === "light"
                                          ? `Use ${themeOption.label} light mode`
                                          : `Use ${themeOption.label} dark mode`
                                      }
                                      aria-pressed={isPicked}
                                      onClick={(event) => {
                                        event.stopPropagation();
                                        if (mode === "light") {
                                          onLightThemeChange(themeOption.id);
                                        } else {
                                          onDarkThemeChange(themeOption.id);
                                        }
                                      }}
                                      className={cn(
                                        "relative flex size-[68px] shrink-0 items-center justify-center rounded-full border-0 bg-transparent p-1.5 shadow-none motion-safe:transition-transform motion-safe:duration-150 motion-safe:ease-out motion-safe:hover:scale-105 hover:bg-transparent",
                                        isPicked && "motion-safe:hover:scale-100",
                                      )}
                                    >
                                      <ThemeOrb palette={themeOption.previews[mode]} mode={mode} />
                                      {isPicked ? (
                                        <>
                                          <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute inset-0 rounded-full"
                                            style={{
                                              boxShadow: "inset 0 0 0 2px var(--vault-ring)",
                                            }}
                                          />
                                          <span
                                            aria-hidden="true"
                                            className="pointer-events-none absolute right-0.5 bottom-0.5 flex size-5 items-center justify-center rounded-full border border-[var(--ui-border)] bg-[var(--vault-surface-bg)] text-[var(--ui-foreground)] shadow-sm"
                                          >
                                            {mode === "light" ? (
                                              <SunIcon className="size-3" />
                                            ) : (
                                              <MoonIcon className="size-3" />
                                            )}
                                          </span>
                                        </>
                                      ) : null}
                                    </Button>
                                  );
                                })}
                              </div>

                              <div className="flex items-center px-3.5 pt-1.5 pb-3">
                                <Button
                                  onClick={(event) => {
                                    event.stopPropagation();
                                    onThemeChange(themeOption.id);
                                  }}
                                  className="h-auto border-0 bg-transparent px-0 py-0 text-sm font-medium text-[var(--ui-foreground)] shadow-none hover:bg-transparent"
                                >
                                  {themeOption.label}
                                </Button>
                              </div>
                            </div>
                          );
                        })}
                      </div>
                    </section>
                  </>
                ) : (
                  KEYBINDING_CATEGORIES.map((category) => {
                    const bindings = APP_KEYBINDINGS.filter(
                      (binding) => binding.category === category,
                    );
                    if (bindings.length === 0) return null;
                    return (
                      <section
                        key={category}
                        aria-labelledby={`settings-keybindings-${category.toLowerCase()}`}
                      >
                        <h3
                          id={`settings-keybindings-${category.toLowerCase()}`}
                          className="mb-3 text-sm font-semibold text-[var(--ui-foreground)]"
                        >
                          {category}
                        </h3>
                        <div className="divide-y divide-[var(--ui-border)] overflow-hidden rounded-xl border border-[var(--ui-border)] bg-[var(--vault-card-bg)]">
                          {bindings.map((binding) => {
                            const keyParts = formatKeybindingParts(binding.shortcut);
                            return (
                              <div
                                key={binding.id}
                                className="flex items-center justify-between gap-4 px-4 py-3"
                              >
                                <div className="min-w-0">
                                  <div className="text-sm font-medium text-[var(--ui-foreground)]">
                                    {binding.label}
                                  </div>
                                  <div className="text-xs text-[var(--ui-muted-foreground)]">
                                    {binding.description}
                                  </div>
                                </div>
                                <div className="flex shrink-0 items-center gap-1">
                                  {keyParts.map((part) => (
                                    <kbd
                                      key={part}
                                      className="inline-flex min-w-6 items-center justify-center rounded-md border border-[var(--ui-border)] bg-[var(--vault-surface-bg)] px-1.5 py-0.5 font-mono text-xs font-medium text-[var(--ui-foreground)]"
                                    >
                                      {part}
                                    </kbd>
                                  ))}
                                </div>
                              </div>
                            );
                          })}
                        </div>
                      </section>
                    );
                  })
                )}
              </div>
            </div>
          </div>
        </div>
      </DialogContent>
    </Dialog>
  );
}
