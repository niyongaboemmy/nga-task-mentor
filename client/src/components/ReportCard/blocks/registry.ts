/**
 * Block type -> React renderer. Other features may add or replace a
 * renderer with registerBlockRenderer (e.g. a richer comments block)
 * without editing this file.
 */
import type { BlockType } from "../../../vendor/report-card-engine";
import type { BlockRenderer } from "./types";
import HeaderBlock from "./HeaderBlock";
import TitleBlock from "./TitleBlock";
import IdentityBlock from "./IdentityBlock";
import QualificationBlock from "./QualificationBlock";
import ResultsTableBlock from "./ResultsTableBlock";
import CommentsBlock from "./CommentsBlock";
import DecisionBlock from "./DecisionBlock";
import DeliberationBlock from "./DeliberationBlock";
import GradingScaleBlock from "./GradingScaleBlock";
import KeyBlock from "./KeyBlock";
import SignaturesBlock from "./SignaturesBlock";
import VerificationBlock from "./VerificationBlock";
import FooterBlock from "./FooterBlock";
import AttendanceBlock from "./AttendanceBlock";
import AttributesBlock from "./AttributesBlock";
import NextTermBlock from "./NextTermBlock";
import CustomFieldsBlock from "./CustomFieldsBlock";

const RENDERERS: Record<string, BlockRenderer> = {
  header: HeaderBlock,
  title: TitleBlock,
  identity: IdentityBlock,
  qualification: QualificationBlock,
  results_table: ResultsTableBlock,
  comments: CommentsBlock,
  decision: DecisionBlock,
  deliberation: DeliberationBlock,
  grading_scale: GradingScaleBlock,
  key: KeyBlock,
  signatures: SignaturesBlock,
  verification: VerificationBlock,
  footer_contacts: FooterBlock,
  attendance: AttendanceBlock,
  attributes: AttributesBlock,
  next_term: NextTermBlock,
  custom_fields: CustomFieldsBlock,
} satisfies Record<BlockType, BlockRenderer>;

export function blockRenderer(type: string): BlockRenderer | undefined {
  return RENDERERS[type];
}

/** Add or replace the renderer of a block type. Returns a function that restores the previous one. */
export function registerBlockRenderer(type: BlockType, renderer: BlockRenderer): () => void {
  const prev = RENDERERS[type];
  RENDERERS[type] = renderer;
  return () => {
    RENDERERS[type] = prev;
  };
}
