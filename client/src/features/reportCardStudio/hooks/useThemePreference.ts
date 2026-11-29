import { useCallback, useEffect, useState } from "react";
import { useTheme } from "../../../contexts/ThemeContext";
import { useMediaQuery } from "./useMediaQuery";

export type ThemePreference = "auto" | "light" | "dark";
const KEY = "rcstudio.theme";

function readPref(): ThemePreference {
  try {
    const v = localStorage.getItem(KEY);
    return v === "light" || v === "dark" || v === "auto" ? v : "auto";
  } catch {
    return "auto";
  }
}

/**
 * Auto / Light / Dark for the Studio, wired to the app theme: Light and Dark
 * set the app theme; Auto follows the device and keeps the app theme in step
 * with it. The card itself is always light paper.
 */
export function useThemePreference() {
  const { theme, setTheme } = useTheme();
  const [pref, setPref] = useState<ThemePreference>(readPref);
  const deviceDark = useMediaQuery("(prefers-color-scheme: dark)");

  useEffect(() => {
    const want = pref === "auto" ? (deviceDark ? "dark" : "light") : pref;
    if (want !== theme) setTheme(want);
  }, [pref, deviceDark, theme, setTheme]);

  const cycle = useCallback(() => {
    const next: ThemePreference = pref === "auto" ? "light" : pref === "light" ? "dark" : "auto";
    setPref(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
    return next;
  }, [pref]);

  const choose = useCallback((next: ThemePreference) => {
    setPref(next);
    try {
      localStorage.setItem(KEY, next);
    } catch {
      /* per-viewer convenience only */
    }
  }, []);

  return { pref, cycle, choose, dark: theme === "dark" };
}
