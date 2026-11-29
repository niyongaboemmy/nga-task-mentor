import { previewVerifyInfo } from "../../../../vendor/report-card-engine";
import type { Block } from "../../../../vendor/report-card-engine";
import { useStudio } from "../../store/hooks";
import { previewVersion } from "../../store/selectors";

export function useQrBlock(): Block | null {
  return useStudio((s) => s.doc?.draft.layout.blocks.find((b) => b.type === "verification") ?? null);
}

/** A sample code for the learner on the canvas (preview only; real cards carry their snapshot's code). */
export function useSampleVerify() {
  const school = useStudio((s) => s.sample.school);
  const year = useStudio((s) => s.sample.data?.year ?? null);
  const card = useStudio((s) => s.view.card);
  const studentId = useStudio((s) => s.view.studentId ?? s.sample.data?.students[0]?.id ?? 1);
  const version = useStudio((s) => previewVersion(s));
  return previewVerifyInfo({
    schoolCode: school?.code ?? null,
    year: year == null ? null : String(year),
    annual: card === "year",
    term: card === "year" ? null : Number(card.slice(1)) || 1,
    studentId,
    version,
    base: school?.verify_base ?? null,
  });
}

