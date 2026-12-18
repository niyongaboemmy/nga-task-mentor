/**
 * Logos, signatures and stamp: one row per image with upload / replace /
 * remove, an inline progress ring and "checking" state, the logo size, and a
 * picker to add a signature for another role. Removing only clears the
 * reference in the current scope (undoable); deleting the stored file is in
 * the image library.
 */
import { useMemo } from "react";
import { ImagePlus, Pencil, X } from "lucide-react";
import { ROLE_LABELS, THEME_RANGES, logoSizePatch } from "../../../../vendor/report-card-engine";
import { Skeleton } from "../../../../components/ui/Skeleton";
import { useAssetResolver } from "../../api/assets";
import { useStudio } from "../../store/hooks";
import { useStudioActions } from "../../shell/actionsContext";
import { BRAND_STRINGS as B } from "../strings";
import { assetRefIn, scopeTheme } from "../scope";
import type { BrandApi } from "../useBrand";
import { OriginBadge, RangeField } from "../controls/fields";
import ProgressRing from "./ProgressRing";
import { openAssetEditor } from "./editorStore";
import { FIXED_ASSET_KEYS, assetHint, assetName, roleLabel, signatureRoles } from "./assetKeys";
import { clearUploadError, pickAssetFile, retryUpload, setAssetRef, useUpload, type UploadDeps } from "./uploads";

function AssetRow({ assetKey, brand, url, pending, deps, removable }: { assetKey: string; brand: BrandApi; url: string | null; pending: boolean; deps: UploadDeps; removable: boolean }) {
  const up = useUpload(assetKey);
  const name = assetName(assetKey);
  const busy = !!up && up.phase !== "error";
  const status = !up
    ? null
    : up.phase === "preparing"
      ? B.assets.preparing
      : up.phase === "uploading"
        ? B.assets.uploading(up.pct)
        : up.phase === "processing"
          ? B.assets.processing
          : up.message;
  return (
    <div className="rcb-asset" aria-busy={busy}>
      <div className="rcb-aimg">
        {url ? <img src={url} alt="" /> : pending ? <Skeleton className="h-full w-full rounded-none" /> : <ImagePlus size={18} aria-hidden="true" />}
        {busy ? (
          <span className="ring">
            <ProgressRing pct={up!.pct} spin={up!.phase !== "uploading"} label={status || name} />
          </span>
        ) : null}
      </div>
      <div className="min-w-0">
        <b className="flex items-center gap-1.5">
          <span className="truncate">{name}</span>
          <OriginBadge brand={brand} field={assetKey} />
        </b>
        {status ? (
          <small className={up?.phase === "error" ? "err" : undefined} role={up?.phase === "error" ? "alert" : "status"}>
            {status}
          </small>
        ) : (
          <small>{assetHint(assetKey)}</small>
        )}
      </div>
      <div className="acts">
        {up?.phase === "error" ? (
          <>
            <button type="button" className="rcs-btn sm pri" onClick={() => (up.retryable ? retryUpload(assetKey, deps) : (clearUploadError(assetKey), pickAssetFile(assetKey, deps)))}>
              {up.retryable ? B.assets.retry : B.assets.chooseAnother}
            </button>
            <button type="button" className="rcb-reset" aria-label={B.assets.removeAria(name)} title={B.assets.remove} onClick={() => clearUploadError(assetKey)}>
              <X size={13} aria-hidden="true" />
            </button>
          </>
        ) : (
          <>
            <button type="button" className="rcs-btn sm" disabled={busy || brand.readOnly} onClick={() => pickAssetFile(assetKey, deps)}>
              {url ? B.assets.replace : B.assets.upload}
            </button>
            {url && !brand.readOnly ? (
              <button type="button" className="rcs-btn sm pri" disabled={busy} aria-label={B.assets.editAria(name)} onClick={() => openAssetEditor(assetKey)}>
                <Pencil size={13} aria-hidden="true" /> {B.assets.edit}
              </button>
            ) : null}
            {removable && !busy && !brand.readOnly ? (
              <button type="button" className="rcb-reset" aria-label={B.assets.removeAria(name)} title={B.assets.remove} onClick={() => setAssetRef(deps.actions, deps.scope, assetKey, null, B.assets.removed(name))}>
                <X size={13} aria-hidden="true" />
              </button>
            ) : null}
          </>
        )}
      </div>
    </div>
  );
}

export default function AssetsSection({ brand }: { brand: BrandApi }) {
  const actions = useStudioActions();
  const doc = useStudio((s) => s.doc);
  const resolveAsset = useAssetResolver(doc?.brand, doc?.draft.layout.theme);
  const deps: UploadDeps = { actions, scope: brand.scope, readOnly: brand.readOnly };
  const roles = useMemo(() => signatureRoles(doc?.draft, doc?.brand, doc?.draft.layout.theme), [doc]);
  const keys = [...FIXED_ASSET_KEYS.slice(0, 2), ...roles.map((r) => `signature:${r}`), "stamp"];
  const others = Object.keys(ROLE_LABELS).filter((r) => !roles.includes(r));

  /** Effective image (card over school), as a URL the browser can show. */
  const refOf = (key: string): string | null => (doc ? assetRefIn(doc.draft.layout.theme, key) ?? assetRefIn(doc.brand, key) : null);
  const urlOf = (key: string): string | null => {
    const ref = refOf(key);
    return ref ? resolveAsset(ref) : null;
  };

  return (
    <>
      {keys.map((k) => (
        <AssetRow key={k} assetKey={k} brand={brand} url={urlOf(k)} pending={!!refOf(k) && !urlOf(k)} deps={deps} removable={!!doc && !!assetRefIn(scopeTheme(doc, brand.scope), k)} />
      ))}
      {others.length && !brand.readOnly ? (
        <div className="rcs-row">
          <label className="grow text-[13px]" htmlFor="rcb-addsig">
            {B.assets.addSignature}
          </label>
          <select
            id="rcb-addsig"
            value=""
            onChange={(e) => {
              if (e.target.value) pickAssetFile(`signature:${e.target.value}`, deps);
            }}
          >
            <option value="">{B.assets.choose}</option>
            {others.map((r) => (
              <option key={r} value={r}>
                {roleLabel(r)}
              </option>
            ))}
          </select>
        </div>
      ) : null}
      <RangeField brand={brand} field="logo_height" label={B.assets.logoSize} min={THEME_RANGES.logo_height[0]} max={THEME_RANGES.logo_height[1]} step={2} changed={B.assets.logoSizeChanged} patch={logoSizePatch} resetKeys={["logo_height", "logo_max_width"]} />
      <p className="rcs-hint">{B.assets.hint}</p>
    </>
  );
}
