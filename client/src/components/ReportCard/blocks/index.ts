/** React block library for report cards (Studio, workbench, learner and parent views). */
export { default as ReportCardView } from "./ReportCardView";
export type { ReportCardViewProps } from "./ReportCardView";
export { default as PhoneReportCard } from "./PhoneReportCard";
export type { PhoneReportCardProps } from "./PhoneReportCard";
export { default as CardStyles } from "./CardStyles";
export { buildContext, findStudent } from "./context";
export type { BuildContextInput } from "./context";
export { blockRenderer, registerBlockRenderer } from "./registry";
export { fitTables } from "./fitTables";
export { cellValue, headerFor, componentLabel, subjectComment, classTeacherComment, addressName, firstName, cellOf, notEnrolledIn } from "./cells";
export { QrCode, Rule, Logo, Crest, SignatureCells, qrSize } from "./parts";
export type { LineKey } from "./parts";
export { CARD_STRINGS } from "./strings";
export type { AttendanceRecord, BlockContext, BlockRenderer, BlockRendererProps, CardExtras, CardSchool, CardSelection } from "./types";
