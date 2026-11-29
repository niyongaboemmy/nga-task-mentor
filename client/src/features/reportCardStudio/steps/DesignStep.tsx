/**
 * Step 3, Design: style, the school colours entry point (the brand kit of
 * Phase 7, linked through the registries), page orientation and paper, the
 * reorderable block list and the add-block palette.
 */
import { useStore } from "react-redux";
import { Palette } from "lucide-react";
import { BLOCKS, BLOCK_TYPES, STYLE_RESET, THEME_PRESETS } from "../../../vendor/report-card-engine";
import type { Block, BlockType } from "../../../vendor/report-card-engine";
import type { RootState } from "../../../store";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { insertBlock } from "../shell/blockActions";
import { commandRegistry } from "../commands/registry";
import { inspectorRegistry } from "../shell/inspectorRegistry";
import { Btn, Seg } from "../ui/controls";
import { notify } from "../ui/notify";
import { useSessionHost } from "../canvas/useSessionHost";
import Phase6Styles from "./Phase6Styles";
import BlockList, { scrollToBlock } from "./BlockList";
import { BRAND_KIT_SECTION_ID, brandKitTarget, designSectionRegistry, openBrandKit } from "./designSections";
import { GroupTitle } from "./fields";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.design;
const NO_BLOCKS: Block[] = [];
const STYLE_FONT = { classic: "serif", modern: "sans", compact: "sans" } as const;

function StyleTiles({ readOnly }: { readOnly: boolean }) {
  const actions = useStudioActions();
  const style = useStudio((s) => s.doc?.draft.layout.page.style || "classic");
  return (
    <div className="rcs-grp">
      <GroupTitle>{S.style}</GroupTitle>
      <div className="rcs-tiles">
        {(["classic", "modern", "compact"] as const).map((k) => (
          <button
            key={k}
            type="button"
            className="rcs-tile"
            aria-pressed={style === k}
            disabled={readOnly}
            onClick={() =>
              actions.edit(S.styleSet(S.styles[k][0]), (d) => {
                d.draft.layout.page.style = k;
                d.draft.layout.page.font = STYLE_FONT[k];
              })
            }
          >
            <b>{S.styles[k][0]}</b>
            <span>{S.styles[k][1]}</span>
          </button>
        ))}
      </div>
    </div>
  );
}

/** "School colours and type": the link to the brand kit, plus quick looks while it is not registered. */
function BrandEntry({ readOnly }: { readOnly: boolean }) {
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const scope = useStudio((s) => s.scope);
  // Re-render when the brand kit registers its command or panel.
  commandRegistry.useItems();
  inspectorRegistry.useItems();
  const target = brandKitTarget(store.getState().studio, actions);
  return (
    <div className="rcs-grp">
      <GroupTitle term="brand_scope">{S.look}</GroupTitle>
      <p className="rcs-hint">{S.lookText}</p>
      <Btn
        block
        variant={target ? "pri" : undefined}
        onClick={() => {
          if (!openBrandKit(store.getState().studio, actions)) notify.info(S.brandUnavailable);
        }}
      >
        <Palette size={14} aria-hidden="true" /> {S.openBrand}
      </Btn>
      {target ? null : (
        <>
          <Seg
            small
            label={S.look}
            value={scope}
            onChange={(v) => actions.setScope(v)}
            options={[
              { value: "school", label: S.scopeSchool },
              { value: "card", label: S.scopeCard },
            ]}
          />
          <div className="rcs-tiles">
            {THEME_PRESETS.map((p) => (
              <button
                key={p.name}
                type="button"
                className="rcs-tile"
                disabled={readOnly}
                onClick={() =>
                  actions.editTheme(S.themeSet(p.name), (t) => {
                    Object.assign(t, STYLE_RESET, p.theme);
                  })
                }
              >
                <span className="flex gap-1" aria-hidden="true">
                  {[p.theme.accent, p.theme.rule, p.theme.head_band || "#ffffff"].map((c, i) => (
                    <i key={i} className="block h-3.5 w-3.5 rounded-full border border-[var(--line)]" style={{ background: c }} />
                  ))}
                </span>
                <b>{p.name}</b>
              </button>
            ))}
          </div>
        </>
      )}
    </div>
  );
}

function PageGroup({ readOnly }: { readOnly: boolean }) {
  const actions = useStudioActions();
  const page = useStudio((s) => s.doc?.draft.layout.page);
  if (!page) return null;
  return (
    <div className="rcs-grp">
      <GroupTitle>{S.page}</GroupTitle>
      <Seg
        small
        label={S.page}
        value={page.orientation}
        onChange={(v) => !readOnly && actions.edit(v === "landscape" ? S.landscapeSet : S.portraitSet, (d) => (d.draft.layout.page.orientation = v))}
        options={[
          { value: "portrait", label: S.portrait },
          { value: "landscape", label: S.landscape },
        ]}
      />
      <div className="rcs-row">
        <span className="grow">{S.size}</span>
        <Seg
          small
          label={S.size}
          value={page.size}
          onChange={(v) => !readOnly && actions.edit(S.sizeSet(v), (d) => (d.draft.layout.page.size = v))}
          options={[
            { value: "A4", label: "A4" },
            { value: "Letter", label: "Letter" },
          ]}
        />
      </div>
    </div>
  );
}

function AddBlocks({ readOnly }: { readOnly: boolean }) {
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const blocks = useStudio((s) => s.doc?.draft.layout.blocks ?? NO_BLOCKS);
  const missing = BLOCK_TYPES.filter((k) => !blocks.some((b) => b.type === k));
  const add = (type: BlockType) => {
    if (!insertBlock(actions, type, blocks.length)) return;
    const nb = store.getState().studio.doc?.draft.layout.blocks.find((b) => b.type === type);
    if (nb) {
      actions.select({ type: "block", id: nb.id });
      requestAnimationFrame(() => scrollToBlock(nb.id));
    }
  };
  return (
    <div className="rcs-grp">
      <GroupTitle>{S.add}</GroupTitle>
      {missing.length ? (
        <div className="rcs6-addgrid">
          {missing.map((k) => (
            <button key={k} type="button" disabled={readOnly} title={BLOCKS[k]} onClick={() => add(k)}>
              + {BLOCKS[k]}
            </button>
          ))}
        </div>
      ) : (
        <p className="rcs-hint">{S.everything}</p>
      )}
    </div>
  );
}

export default function DesignStep() {
  useSessionHost();
  const readOnly = useStudio((s) => s.readOnly);
  const sections = designSectionRegistry.useItems();
  const replacesBrand = sections.some((s) => s.id === BRAND_KIT_SECTION_ID);
  return (
    <>
      <Phase6Styles />
      <StyleTiles readOnly={readOnly} />
      {replacesBrand ? null : <BrandEntry readOnly={readOnly} />}
      {sections.map((s) => (
        <s.Component key={s.id} />
      ))}
      <PageGroup readOnly={readOnly} />
      <div className="rcs-grp">
        <GroupTitle aside={<span className="rcs-hint">{S.dragHint}</span>}>{S.blocks}</GroupTitle>
        <BlockList />
      </div>
      <AddBlocks readOnly={readOnly} />
      <div className="rcs6-callout">
        <b>{S.tipTitle}</b>
        <span>{S.tip}</span>
      </div>
    </>
  );
}
