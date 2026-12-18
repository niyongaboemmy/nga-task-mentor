/**
 * The logo printed on the report cards: shown at its real size on the head of
 * a card, and edited in the Image Studio. Saving replaces the logo in the
 * school's brand kit (the one every card reads) and, when chosen, the
 * school's own logo in the MIS.
 */
import { useCallback, useEffect, useRef, useState } from "react";
import { AlertCircle, ImagePlus, Lock, Pencil, RotateCcw, Ruler, School } from "lucide-react";
import { toast } from "react-toastify";
import ngaLogo from "../../../assets/branding/nga-logo-horizontal.png";
import { CardLogoApi, type CardLogo } from "../../../services/cardLogoApi";
import { apiMessage } from "../../../services/reportCardWorkflowApi";
import { Skeleton } from "../../ui/Skeleton";
import ImageStudio, { type ImageStudioResult } from "../../imageStudio";
import CardLogoSizePanel, { LogoOnCard, type LogoSize } from "../CardLogoSizePanel";
import { GHOST_BTN, HINT, PANEL, PRIMARY_BTN } from "./parts";

interface Opened {
  source: Blob | string;
  name: string;
  /** Not the cards' own logo yet, so saving always stores the picture. */
  fresh: boolean;
  fromSchool: boolean;
}

const statusOf = (e: unknown) => (e as { response?: { status?: number } })?.response?.status;

export default function CardLogoCard() {
  const [logo, setLogo] = useState<CardLogo | null>(null);
  const [failed, setFailed] = useState(false);
  const [opened, setOpened] = useState<Opened | null>(null);
  const [size, setSize] = useState<LogoSize>({ logo_height: 64, logo_max_width: 200 });
  const file = useRef<HTMLInputElement>(null);

  const load = useCallback(async () => {
    setFailed(false);
    try {
      setLogo(await CardLogoApi.get());
    } catch {
      setFailed(true);
    }
  }, []);
  useEffect(() => {
    void load();
  }, [load]);

  const open = (o: Opened) => {
    if (logo) setSize({ logo_height: logo.logo_height, logo_max_width: logo.logo_max_width });
    setOpened(o);
  };

  const save = async (r: ImageStudioResult) => {
    if (!logo) return;
    let next: CardLogo;
    try {
      next = await CardLogoApi.save({ file: r.imageChanged ? r.blob : null, size, etag: logo.etag });
    } catch (e) {
      if (statusOf(e) === 409) {
        // Take the latest version so the next Save goes through, and say what happened.
        await load();
        throw new Error("Someone changed the school's card design meanwhile. Check the logo, then save again.");
      }
      throw new Error(apiMessage(e, "The logo could not be saved."));
    }
    setLogo(next);
    setOpened(null);
    toast.success("Card logo saved. New cards print it; issued cards keep the one they had.");
    if (!r.destinations.includes("mis")) return;
    try {
      setLogo(await CardLogoApi.saveToSchool(r.blob));
      toast.success("The school's logo in the MIS is updated too.");
    } catch (e) {
      toast.error(apiMessage(e, "The cards have the new logo, but the MIS did not take it."));
    }
  };

  const shown = logo?.url ?? (logo?.source === "builtin" ? ngaLogo : null);
  const schoolUrl = logo?.school.logo_url ?? null;

  return (
    <section aria-labelledby="rc-logo-title" className={`${PANEL} p-4 sm:p-6`} data-testid="card-logo">
      <div className="grid items-center gap-5 md:grid-cols-[minmax(0,1.15fr)_minmax(0,1fr)] md:gap-8">
        {failed ? (
          <div role="alert" className="grid min-h-40 place-items-center rounded-2xl border border-gray-200 p-5 text-center dark:border-white/10">
            <div className="space-y-3">
              <AlertCircle className="mx-auto h-6 w-6 text-red-500" aria-hidden />
              <p className="text-sm text-gray-600 dark:text-gray-400">The card logo couldn't be loaded.</p>
              <button type="button" className={GHOST_BTN} onClick={() => void load()}>
                <RotateCcw className="h-4 w-4" aria-hidden /> Try again
              </button>
            </div>
          </div>
        ) : !logo ? (
          <Skeleton className="h-44 w-full rounded-2xl" />
        ) : shown ? (
          <LogoOnCard src={shown} size={logo} schoolName={logo.school.name} />
        ) : (
          <div className="grid min-h-40 place-items-center rounded-2xl border border-dashed border-gray-300 p-5 text-center dark:border-white/15">
            <div>
              <ImagePlus className="mx-auto h-7 w-7 text-gray-400" aria-hidden />
              <p className="mt-2 text-sm font-medium text-gray-800 dark:text-gray-200">No logo on the cards yet</p>
              <p className={HINT}>They print the school's name instead.</p>
            </div>
          </div>
        )}

        <div>
          <h2 id="rc-logo-title" className="text-lg font-semibold text-gray-900 dark:text-gray-50">
            Card logo
          </h2>
          <p className={`mt-1 ${HINT}`}>Printed at the top of every report card. Crop it, cut its empty edges, change its colours or make it larger.</p>
          {logo ? (
            logo.can_edit ? (
              <div className="mt-4 flex flex-wrap gap-2">
                {shown ? (
                  <button type="button" className={PRIMARY_BTN} data-testid="edit-logo" onClick={() => open({ source: shown, name: "card-logo", fresh: logo.source !== "card", fromSchool: false })}>
                    <Pencil className="h-4 w-4" aria-hidden /> Edit logo
                  </button>
                ) : null}
                <button type="button" className={shown ? GHOST_BTN : PRIMARY_BTN} onClick={() => file.current?.click()}>
                  <ImagePlus className="h-4 w-4" aria-hidden /> {shown ? "Replace" : "Upload a logo"}
                </button>
                {schoolUrl ? (
                  <button type="button" className={GHOST_BTN} onClick={() => open({ source: schoolUrl, name: "school-logo", fresh: true, fromSchool: true })}>
                    <School className="h-4 w-4" aria-hidden /> Use the school's logo
                  </button>
                ) : null}
              </div>
            ) : (
              <p className={`mt-4 flex items-start gap-1.5 ${HINT}`}>
                <Lock className="mt-0.5 h-3.5 w-3.5 flex-none" aria-hidden /> Only people who manage the report card templates can change it.
              </p>
            )
          ) : failed ? null : (
            <div className="mt-4 flex gap-2">
              <Skeleton className="h-10 w-28 rounded-full" />
              <Skeleton className="h-10 w-28 rounded-full" />
            </div>
          )}
        </div>
      </div>

      <input
        ref={file}
        type="file"
        hidden
        aria-label="Choose a logo"
        accept="image/png,image/jpeg,image/webp,image/svg+xml"
        onChange={(e) => {
          const f = e.target.files?.[0];
          e.target.value = "";
          if (f) open({ source: f, name: f.name, fresh: true, fromSchool: false });
        }}
      />

      {opened && logo ? (
        <ImageStudio
          source={opened.source}
          isNew={opened.fresh}
          title="Card logo"
          subtitle="Report cards"
          fileName={opened.name}
          formats={["png", "jpeg"]}
          maxPx={1600}
          maxBytes={2 * 1024 * 1024}
          destinations={
            logo.school.can_edit
              ? [
                  {
                    id: "mis",
                    label: "Also the school's logo in the MIS",
                    hint: "The report cards are always updated. This also replaces the Documents logo, printed on the school's other documents.",
                    defaultOn: opened.fromSchool || !logo.school.has_documents_logo,
                  },
                ]
              : []
          }
          extraTool={{
            id: "on-card",
            label: "On the card",
            icon: <Ruler size={19} aria-hidden />,
            changed: size.logo_height !== logo.logo_height || size.logo_max_width !== logo.logo_max_width,
            render: ({ preview }) => <CardLogoSizePanel preview={preview} size={size} onChange={setSize} schoolName={logo.school.name} />,
          }}
          saveLabel="Save the logo"
          onSave={save}
          onClose={() => setOpened(null)}
        />
      ) : null}
    </section>
  );
}
