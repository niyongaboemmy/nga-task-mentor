import { readAsset } from "../reportCardTemplates/assets";
import type { GetAssetBytes } from "./types";

/**
 * Brand asset bytes from the Studio asset store (report_card_assets on the
 * file server), in the current tenant context. Deleted assets stay readable,
 * so old snapshots keep their logos and signatures. Errors (missing asset,
 * file server down) reject; ImageLoader logs them and leaves the image out.
 */
export const studioAssetBytes: GetAssetBytes = async (id) => {
  const { asset, data } = await readAsset(id);
  return { bytes: data, mime: asset.mime };
};
