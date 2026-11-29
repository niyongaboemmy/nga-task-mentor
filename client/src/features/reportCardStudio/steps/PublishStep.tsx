/**
 * Step 4, Publish: the checklist with progress and fixes, what changes for
 * families (on this device and as a dry run on a real class), the binding
 * chips, and the publish dialog (the guide's primary button opens it).
 */
import { useStudioActions } from "../shell/actionsContext";
import { useLiveResult } from "../shell/resultContext";
import InfoTip from "../ui/InfoTip";
import { useSessionHost } from "../canvas/useSessionHost";
import Phase6Styles from "./Phase6Styles";
import Checklist from "./Checklist";
import DryRunPanel from "./DryRunPanel";
import BindingChips, { BINDINGS_GROUP_ID, useBindingName, useProgrammes } from "./BindingChips";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.publish;

export default function PublishStep() {
  useSessionHost();
  const actions = useStudioActions();
  const { suggestions } = useLiveResult();
  const programmes = useProgrammes();
  const bindingName = useBindingName(programmes.programmes);
  const goBindings = () => {
    const el = document.getElementById(BINDINGS_GROUP_ID);
    el?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
    el?.focus({ preventScroll: true });
  };
  return (
    <>
      <Phase6Styles />
      <Checklist bindingName={bindingName} onBindings={goBindings} />
      {suggestions.length ? (
        <p className="rcs-hint">
          <button type="button" className="rcs-btn ghost sm" onClick={() => (actions.select(null), actions.openProperties())}>
            {GUIDE_STRINGS.publish.warnings(suggestions.length)}
          </button>
        </p>
      ) : null}
      <DryRunPanel />
      <BindingChips data={programmes} />
      <p className="rcs-hint inline-flex items-center gap-1">
        {S.approvedKeep} <InfoTip term="snapshot" />
      </p>
    </>
  );
}
