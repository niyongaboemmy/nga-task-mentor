import { useStore } from "react-redux";
import type { RootState } from "../../../store";
import { useStudio } from "../store/hooks";
import { inspectorRegistry, panelsFor } from "./inspectorRegistry";
import InfoTip from "../ui/InfoTip";
import { FadeIn } from "../ui/motion";
import { STUDIO_STRINGS as T } from "../ui/strings";

/** Properties: the registered panels for the current selection (or the suggestions when nothing is selected). */
export default function PropertiesPane() {
  const store = useStore<RootState>();
  const selection = useStudio((s) => s.selection);
  // Re-render when the draft changes so panels and headers stay current.
  useStudio((s) => s.doc);
  const all = inspectorRegistry.useItems();
  const state = store.getState().studio;
  const panels = panelsFor(all, selection, state);
  const header = panels.map((p) => p.header?.(selection, state)).find(Boolean) || { eyebrow: T.props.eyebrow, title: T.props.nothingSelected, text: T.props.nothingHint };
  const key = selection ? `${selection.type}:${selection.id}` : "none";
  return (
    <>
      <div className="rcs-ph">
        <span className="eyebrow">
          {header.eyebrow}
          {header.glossary ? <InfoTip term={header.glossary} /> : null}
        </span>
        <h2>{header.title}</h2>
        {header.text ? <p>{header.text}</p> : null}
      </div>
      <div className="rcs-scroll" id="rcs-props-scroll">
        <FadeIn key={key} className="rcs-pb" duration={0.12}>
          {panels.map((p) => (
            <p.Component key={p.id} selection={selection} />
          ))}
        </FadeIn>
      </div>
    </>
  );
}
