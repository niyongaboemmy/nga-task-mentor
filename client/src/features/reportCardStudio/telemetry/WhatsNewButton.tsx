import { useState } from "react";
import { Sparkles } from "lucide-react";
import StudioDialog from "../ui/StudioDialog";
import { Btn } from "../ui/controls";
import { trackStudio } from "./telemetry";
import { LATEST_WHATS_NEW, WHATS_NEW, WHATS_NEW_STRINGS as S } from "./whatsNew";

const SEEN_KEY = "rc-studio-whats-new-seen";

function seenId(): string | null {
  try {
    return window.localStorage.getItem(SEEN_KEY);
  } catch {
    return null;
  }
}

/** "What's new" for the templates manager: a dot until the newest entry was opened (per browser). */
export default function WhatsNewButton() {
  const [open, setOpen] = useState(false);
  const [unread, setUnread] = useState(() => !!LATEST_WHATS_NEW && seenId() !== LATEST_WHATS_NEW);
  const show = () => {
    setOpen(true);
    setUnread(false);
    trackStudio("whats_new_open");
    try {
      window.localStorage.setItem(SEEN_KEY, LATEST_WHATS_NEW);
    } catch {
      /* private window: the dot comes back next time, nothing else */
    }
  };
  return (
    <>
      <Btn size="sm" variant="ghost" onClick={show} aria-label={unread ? `${S.button} (${S.unread})` : S.button}>
        <Sparkles size={14} aria-hidden="true" /> {S.button}
        {unread ? <span className="ml-1 inline-block h-2 w-2 rounded-full bg-[var(--accent)]" aria-hidden="true" /> : null}
      </Btn>
      {open ? (
        <StudioDialog label={S.title} onClose={() => setOpen(false)}>
          <h2>{S.title}</h2>
          <div className="grid gap-4">
            {WHATS_NEW.map((e) => (
              <section key={e.id} className="grid gap-1.5">
                <h3 className="text-sm font-semibold">
                  {e.title} <span className="rcs-hint font-normal">· {e.date}</span>
                </h3>
                <ul className="grid list-disc gap-1 pl-5 text-[13px]">
                  {e.items.map((it) => (
                    <li key={it}>{it}</li>
                  ))}
                </ul>
              </section>
            ))}
          </div>
          <div className="rcs-row mt-4 justify-end">
            <Btn variant="pri" onClick={() => setOpen(false)}>
              {S.close}
            </Btn>
          </div>
        </StudioDialog>
      ) : null}
    </>
  );
}
