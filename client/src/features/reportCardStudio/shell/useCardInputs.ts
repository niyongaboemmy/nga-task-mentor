import { useMemo } from "react";
import { SCHOOL } from "../../../vendor/report-card-engine";
import type { CardSchool, CardSelection } from "../../../components/ReportCard/blocks";
import { useAssetResolver } from "../api/assets";
import { useStudio } from "../store/hooks";
import { previewVersion } from "../store/selectors";
import { useLiveResult } from "./resultContext";

const FALLBACK_SCHOOL: CardSchool = { ...SCHOOL };

/** Everything the canvas, full screen and thumbnails pass to <ReportCardView> / <PhoneReportCard>. */
export function useCardInputs() {
  const def = useStudio((s) => s.doc?.draft ?? null);
  const brand = useStudio((s) => s.doc?.brand ?? null);
  const school = useStudio((s) => s.sample.school) || FALLBACK_SCHOOL;
  const studentId = useStudio((s) => s.view.studentId);
  const version = useStudio((s) => previewVersion(s));
  const selection = useStudio((s) => s.selection);
  const resolveAsset = useAssetResolver(brand, def?.layout.theme);
  const res = useLiveResult();
  const cardSelection = useMemo<CardSelection>(
    () => ({
      blockId: selection?.type === "block" ? selection.id : null,
      column: selection?.type === "column" ? selection.id : null,
      line: selection?.type === "line" ? selection.id : null,
    }),
    [selection],
  );
  return { def, brand, school, studentId, version, resolveAsset, cardSelection, ...res };
}
