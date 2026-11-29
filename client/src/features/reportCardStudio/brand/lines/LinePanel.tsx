import type { InspectorPanelProps } from "../../shell/inspectorRegistry";
import BrandStyles from "../BrandStyles";
import { BRAND_STRINGS as B } from "../strings";
import { LineControls } from "./LineControls";
import { isLineKey } from "./lineDefs";

/** Properties panel for a line clicked on the card (selection type "line"). */
export default function LinePanel({ selection }: InspectorPanelProps) {
  const key = selection?.id;
  if (!isLineKey(key)) return null;
  return (
    <>
      <BrandStyles />
      <LineControls lineKey={key} />
      <p className="rcs-hint">{B.lines.hint}</p>
    </>
  );
}
