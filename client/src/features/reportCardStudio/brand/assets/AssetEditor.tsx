/**
 * The Image Studio on a brand image (logo, accreditation logo, stamp,
 * signature). Saving goes back to where the image came from: the school brand,
 * or this card when the card has its own. The other one can be chosen, and a
 * logo can also replace the school's logo in the MIS.
 */
import { useEffect, useState } from "react";
import { Ruler } from "lucide-react";
import ImageStudio, { type ImageStudioDestination } from "../../../../components/imageStudio";
import CardLogoSizePanel, { type LogoSize } from "../../../../components/ReportCard/CardLogoSizePanel";
import { CardLogoApi } from "../../../../services/cardLogoApi";
import { apiMessage } from "../../../../services/reportCardWorkflowApi";
import { resolveTheme } from "../../../../vendor/report-card-engine";
import { useAssetResolver } from "../../api/assets";
import { useStudio } from "../../store/hooks";
import type { StudioDoc } from "../../store/studioSlice";
import { useStudioActions } from "../../shell/actionsContext";
import { notify } from "../../ui/notify";
import { BRAND_STRINGS as B } from "../strings";
import { assetRefIn, isSetIn, scopeTheme, writeAssetRef, type BrandScope } from "../scope";
import { assetName } from "./assetKeys";
import { closeAssetEditor, useOpenAsset } from "./editorStore";
import { MAX_UPLOAD_BYTES, MAX_UPLOAD_PX } from "./prepareImage";
import { uploadAsset } from "./uploads";

const E = B.assets.editor;

function Editor({ assetKey, doc }: { assetKey: string; doc: StudioDoc }) {
  const actions = useStudioActions();
  const readOnly = useStudio((s) => s.readOnly);
  const school = useStudio((s) => s.sample?.school?.name ?? null);
  const name = assetName(assetKey);
  const isLogo = assetKey === "logo";

  const ref = assetRefIn(doc.draft.layout.theme, assetKey) ?? assetRefIn(doc.brand, assetKey);
  const resolve = useAssetResolver(doc.brand, doc.draft.layout.theme);
  const url = ref ? resolve(ref) : null;
  // The picture that was opened: saving changes the reference while the studio is still closing.
  const [source, setSource] = useState<string | null>(url);
  useEffect(() => {
    setSource((s) => s ?? url);
  }, [url]);

  const [saved] = useState<LogoSize>(() => {
    const t = resolveTheme(doc.draft, { brand: doc.brand });
    return { logo_height: t.logo_height, logo_max_width: t.logo_max_width };
  });
  const [size, setSize] = useState<LogoSize>(saved);
  const sizeChanged = isLogo && (size.logo_height !== saved.logo_height || size.logo_max_width !== saved.logo_max_width);

  // May this person also change the school's logo in the MIS? Unknown or refused = not offered.
  const [mis, setMis] = useState<{ can: boolean; empty: boolean } | null>(isLogo ? null : { can: false, empty: false });
  useEffect(() => {
    if (!isLogo) return;
    let live = true;
    CardLogoApi.get()
      .then((l) => live && setMis({ can: l.school.can_edit, empty: !l.school.has_documents_logo }))
      .catch(() => live && setMis({ can: false, empty: false }));
    return () => {
      live = false;
    };
  }, [isLogo]);

  const origin: BrandScope = isSetIn(doc, "card", assetKey) ? "card" : "school";
  const destinations: ImageStudioDestination[] = [
    { id: "school", group: "scope", label: E.school, hint: E.schoolHint, defaultOn: origin === "school" },
    { id: "card", group: "scope", label: E.card, hint: E.cardHint, defaultOn: origin === "card" },
    ...(mis?.can ? [{ id: "mis", label: E.mis, hint: E.misHint, defaultOn: mis.empty && origin === "school" }] : []),
  ];

  if (!source || !mis) return null;
  return (
    <ImageStudio
      source={source}
      title={E.title(name)}
      subtitle={origin === "card" ? E.fromCard : E.fromSchool}
      fileName={assetKey.replace(":", "-")}
      formats={["png", "jpeg"]}
      maxPx={MAX_UPLOAD_PX}
      maxBytes={MAX_UPLOAD_BYTES}
      destinations={destinations}
      extraTool={
        isLogo
          ? {
              id: "on-card",
              label: E.onCard,
              icon: <Ruler size={19} aria-hidden />,
              changed: sizeChanged,
              render: ({ preview }) => <CardLogoSizePanel preview={preview} size={size} onChange={setSize} schoolName={school} />,
            }
          : undefined
      }
      onSave={async (r) => {
        const scope: BrandScope = r.destinations.includes("card") ? "card" : "school";
        const also = (d: StudioDoc) => {
          if (sizeChanged) Object.assign(scopeTheme(d, scope, true), size);
          if (scope === "school" && d.draft.layout.theme) {
            // Saved for the whole school: this card follows it again instead of its own copy.
            if (r.imageChanged) writeAssetRef(d.draft.layout.theme, assetKey, null);
            if (sizeChanged) {
              delete d.draft.layout.theme.logo_height;
              delete d.draft.layout.theme.logo_max_width;
            }
          }
        };
        if (r.imageChanged) {
          const file = new File([r.blob], r.name, { type: r.mime });
          const ok = await uploadAsset(assetKey, file, { actions, scope, readOnly }, also);
          if (!ok) throw new Error(E.failed);
        } else if (sizeChanged) actions.edit(B.assets.logoSizeChanged, also);
        if (r.destinations.includes("mis")) {
          try {
            await CardLogoApi.saveToSchool(r.blob);
            notify.success(E.misDone);
          } catch (e) {
            // The card has its logo; only the MIS copy failed.
            notify.error(E.misFailed, { detail: apiMessage(e, "") || undefined });
          }
        }
        closeAssetEditor();
      }}
      onClose={closeAssetEditor}
    />
  );
}

export default function AssetEditor() {
  const key = useOpenAsset();
  const doc = useStudio((s) => s.doc);
  useEffect(() => closeAssetEditor, []);
  if (!key || !doc) return null;
  return <Editor key={key} assetKey={key} doc={doc} />;
}
