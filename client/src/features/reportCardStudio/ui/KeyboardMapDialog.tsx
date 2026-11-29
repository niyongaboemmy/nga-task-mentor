import StudioDialog from "./StudioDialog";
import { Btn, Kbd } from "./controls";
import { STUDIO_STRINGS as T } from "./strings";

/** The keyboard map (?): every Studio shortcut. */
export default function KeyboardMapDialog({ onClose }: { onClose: () => void }) {
  return (
    <StudioDialog label={T.keyboardMap} onClose={onClose}>
      <h2>{T.keyboardMap}</h2>
      <dl className="rcs-kv">
        {T.shortcutsList.map(([k, v]) => (
          <div key={k} className="contents">
            <dt>
              {k.split(" ").map((p) => (
                <span key={p} className="mr-1">
                  <Kbd>{p}</Kbd>
                </span>
              ))}
            </dt>
            <dd>{v}</dd>
          </div>
        ))}
      </dl>
      <div className="rcs-row justify-end">
        <Btn variant="pri" onClick={onClose}>
          {T.close}
        </Btn>
      </div>
    </StudioDialog>
  );
}
