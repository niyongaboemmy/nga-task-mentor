/**
 * The school's stored images: reuse one on this card or the school brand, or
 * delete it (refused with the places that still use it while a live card or
 * the brand kit needs it). Delete offers Undo (server restore).
 */
import { useCallback, useEffect, useState } from "react";
import { Trash2 } from "lucide-react";
import { loadAsset } from "../../api/assets";
import { toStudioError } from "../../api/errors";
import { useStudioActions } from "../../shell/actionsContext";
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { RowsSkeleton } from "../../ui/skeletons";
import { notify } from "../../ui/notify";
import { FadeIn } from "../../ui/motion";
import { BRAND_STRINGS as B } from "../strings";
import type { BrandApi } from "../useBrand";
import { assetApi, type BrandAsset } from "./assetApi";
import { assetName, keyFor } from "./assetKeys";
import { setAssetRef } from "./uploads";

const L = B.library;

function Thumb({ id }: { id: number }) {
  const [url, setUrl] = useState<string | null>(null);
  useEffect(() => {
    let live = true;
    void loadAsset(id).then((u) => live && setUrl(u));
    return () => {
      live = false;
    };
  }, [id]);
  return <div className="th">{url ? <img src={url} alt="" /> : null}</div>;
}

export default function AssetLibrary({ brand }: { brand: BrandApi }) {
  const actions = useStudioActions();
  const [items, setItems] = useState<BrandAsset[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(false);
  const [busy, setBusy] = useState<number | null>(null);
  const showSkeleton = useDelayedFlag(loading && !items);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      setItems(await assetApi.list());
    } catch (e) {
      setError(toStudioError(e).message || L.loadError);
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  const restore = async (a: BrandAsset) => {
    try {
      const back = await assetApi.restore(a.id);
      setItems((list) => (list ? [back, ...list.filter((x) => x.id !== back.id)] : [back]));
      notify.success(L.restored);
    } catch (e) {
      notify.error(L.restoreFailed, { detail: toStudioError(e).message, actionLabel: L.retry, onAction: () => void restore(a) });
    }
  };

  const remove = async (a: BrandAsset) => {
    setBusy(a.id);
    try {
      await assetApi.remove(a.id);
      setItems((list) => list?.filter((x) => x.id !== a.id) ?? null);
      notify.success(L.deleted, { undo: () => void restore(a) });
    } catch (e) {
      const err = toStudioError(e);
      if (err.code === "ASSET_IN_USE") {
        const used = (err.details as { used_by?: string[] } | undefined)?.used_by;
        notify.error(L.inUse(used?.length ? used.join(", ") : L.inUseFallback));
      } else notify.error(L.deleteFailed, { detail: err.message, actionLabel: L.retry, onAction: () => void remove(a) });
    } finally {
      setBusy(null);
    }
  };

  if (showSkeleton) return <RowsSkeleton rows={2} />;
  if (error)
    return (
      <div className="rcb-callout bad" role="alert">
        <b>{L.loadError}</b>
        <span>{error}</span>
        <div>
          <button type="button" className="rcs-btn sm" onClick={() => void load()}>
            {L.retry}
          </button>
        </div>
      </div>
    );
  if (!items) return <div className="h-10" aria-busy="true" />;
  if (!items.length) return <p className="rcs-hint">{L.empty}</p>;

  return (
    <div className="rcb-lib">
      {items.map((a, i) => {
        const key = keyFor(a.kind, a.role);
        const name = assetName(key);
        return (
          <FadeIn key={a.id} index={Math.min(i, 8)}>
            <figure aria-busy={busy === a.id}>
              <Thumb id={a.id} />
              <figcaption title={name}>{name}</figcaption>
              <figcaption>{L.size(a.width, a.height, a.bytes)}</figcaption>
              {brand.readOnly ? null : (
                <div className="acts">
                  <button type="button" className="rcs-btn sm" title={L.asLabel(name)} onClick={() => setAssetRef(actions, brand.scope, key, a.ref, B.assets.updated(name))}>
                    {L.use}
                  </button>
                  <button type="button" className="rcb-reset" disabled={busy === a.id} aria-label={L.deleteAria(name)} title={L.delete} onClick={() => void remove(a)}>
                    <Trash2 size={13} aria-hidden="true" />
                  </button>
                </div>
              )}
            </figure>
          </FadeIn>
        );
      })}
    </div>
  );
}
