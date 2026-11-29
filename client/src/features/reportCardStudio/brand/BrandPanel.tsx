/**
 * The brand kit (plan Phase 7) as one rail section for the Design step:
 * scope + presets, then folds for images, colours, type, page and table,
 * lines, QR verification, the phone card and the image library.
 */
import { useStudio } from "../store/hooks";
import { InspectorSkeleton } from "../ui/skeletons";
import { useDelayedFlag } from "../hooks/useDelayedFlag";
import BrandStyles from "./BrandStyles";
import { BRAND_STRINGS as B } from "./strings";
import { useBrand } from "./useBrand";
import { useBrandUi } from "./brandUi";
import Fold from "./controls/Fold";
import ScopeSection from "./sections/ScopeSection";
import { ColoursSection, LinesSection, PageSection, TypeSection } from "./sections/StyleSections";
import AssetsSection from "./assets/AssetsSection";
import AssetLibrary from "./assets/AssetLibrary";
import { QrRequiredGuard, QrSettings } from "./qr/QrSettings";
import { useQrBlock } from "./qr/qrHooks";
import PhonePreview from "./phone/PhonePreview";
import { Pill } from "../ui/controls";

export default function BrandPanel() {
  const loading = useStudio((s) => !s.doc);
  const showSkeleton = useDelayedFlag(loading);
  if (loading) return showSkeleton ? <InspectorSkeleton /> : null;
  return <BrandPanelBody />;
}

function BrandPanelBody() {
  const brand = useBrand();
  const focusLine = useBrandUi((s) => s.focusLine);
  const qr = useQrBlock();
  const qrMissing = !qr || !!qr.hidden;
  return (
    <div className="grid gap-2.5" aria-label={B.sectionTitle}>
      <BrandStyles />
      <ScopeSection brand={brand} />
      {qrMissing ? <QrRequiredGuard /> : null}
      <Fold id="assets" title={B.folds.assets}>
        <AssetsSection brand={brand} />
      </Fold>
      <Fold id="colours" title={B.folds.colours}>
        <ColoursSection brand={brand} />
      </Fold>
      <Fold id="type" title={B.folds.type}>
        <TypeSection brand={brand} />
      </Fold>
      <Fold id="page" title={B.folds.page}>
        <PageSection brand={brand} />
      </Fold>
      <Fold id="lines" title={B.folds.lines} focusAt={focusLine?.at ?? null}>
        <LinesSection brand={brand} />
      </Fold>
      <Fold
        id="qr"
        title={B.folds.qr}
        extra={qrMissing ? <Pill tone="bad">!</Pill> : null}
      >
        <QrSettings />
      </Fold>
      <Fold id="phone" title={B.folds.phone}>
        <PhonePreview />
      </Fold>
      <Fold id="library" title={B.folds.library}>
        <AssetLibrary brand={brand} />
      </Fold>
    </div>
  );
}
