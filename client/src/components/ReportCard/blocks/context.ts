import { previewVerifyInfo, resolveTheme } from "../../../vendor/report-card-engine";
import type { ResolveThemeOptions, ResultSet, StudentId, StudentResult, TemplateDefinition, Theme, VerifyInfo } from "../../../vendor/report-card-engine";
import type { BlockContext, CardExtras, CardSchool, CardSelection } from "./types";

export interface BuildContextInput {
  def: TemplateDefinition;
  result: ResultSet;
  studentId?: StudentId | null;
  school: CardSchool;
  brand?: Partial<Theme> | null;
  resolveAsset?: ResolveThemeOptions["resolveAsset"];
  /** Already resolved theme (skips resolveTheme). */
  theme?: Theme;
  version?: number;
  /** The real verification of an approved card; absent = the Studio's sample code. */
  verification?: VerifyInfo | null;
  extras?: CardExtras;
  editing?: boolean;
  selection?: CardSelection;
}

export function findStudent(R: ResultSet, id: StudentId | null | undefined): StudentResult | undefined {
  if (id == null) return R.students[0];
  return R.students.find((z) => String(z.st.id) === String(id)) || R.students[0];
}

/** Everything the blocks read for one learner, or null when the class has no learners. */
export function buildContext(input: BuildContextInput): BlockContext | null {
  const s = findStudent(input.result, input.studentId);
  if (!s) return null;
  const R = input.result;
  const theme = input.theme || resolveTheme(input.def, { brand: input.brand || null }, { resolveAsset: input.resolveAsset });
  const verify =
    input.verification ||
    previewVerifyInfo({
      schoolCode: input.school.code,
      year: R.data.year,
      annual: R.annual,
      term: R.periods[0],
      studentId: s.st.id,
      version: input.version,
      base: input.school.verify_base,
    });
  return {
    def: input.def,
    R,
    s,
    data: R.data,
    school: input.school,
    theme,
    verify,
    extras: input.extras || {},
    editing: !!input.editing,
    selection: input.selection || {},
  };
}
