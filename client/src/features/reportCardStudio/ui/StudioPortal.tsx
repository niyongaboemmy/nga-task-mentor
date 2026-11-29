import type { ReactNode } from "react";
import { createPortal } from "react-dom";
import { useTheme } from "../../../contexts/ThemeContext";

/** Portals Studio overlays to <body> inside a .rcs-root wrapper, so they keep the Studio tokens. */
export default function StudioPortal({ children }: { children: ReactNode }) {
  const { theme } = useTheme();
  if (typeof document === "undefined") return null;
  return createPortal(<div className={`rcs-root rcs-portal${theme === "dark" ? " rcs-dark" : ""}`}>{children}</div>, document.body);
}
