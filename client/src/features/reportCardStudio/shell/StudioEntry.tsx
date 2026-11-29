/**
 * /report-cards/templates entry: the templates manager when the Studio is on
 * for this school (app setting studio.enabled), else the old page. The old
 * page stays reachable from the manager as "Old settings" (?view=old).
 */
import type { ReactNode } from "react";
import type { StudioStatus } from "../api/types";
import { useTheme } from "../../../contexts/ThemeContext";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import { TemplatesManagerPage, registerManagerFeatures } from "../manager";
import { registerStudioGuide } from "../guide";
import StudioStyles from "../ui/StudioStyles";
import { ManagerSkeleton } from "../ui/skeletons";

// The manager page shows registered sections (coverage, help) even before the Studio shell loads.
registerManagerFeatures();
registerStudioGuide();

export const OLD_SETTINGS_HREF = "/report-cards/templates?view=old";

/** `status` / `loading` come from the page, which checks the flag before loading this chunk. */
export default function StudioEntry({ legacy, status, loading }: { legacy: ReactNode; status: StudioStatus | null; loading: boolean }) {
  const { theme } = useTheme();
  const showSkeleton = useDelayedFlag(loading);
  if (loading)
    return showSkeleton ? (
      <div className={`rcs-root${theme === "dark" ? " rcs-dark" : ""}`} style={{ background: "transparent" }} aria-busy="true">
        <StudioStyles />
        <ManagerSkeleton />
      </div>
    ) : null;
  if (!status?.enabled) return <>{legacy}</>;
  return <TemplatesManagerPage canManage={status.can_manage} oldSettingsHref={OLD_SETTINGS_HREF} />;
}
