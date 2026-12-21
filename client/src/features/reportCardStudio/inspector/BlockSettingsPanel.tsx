/**
 * Block settings (replaces the shell's core.block panel): the settings of
 * each block type as in the prototype (header, title, identity, results
 * table, decision, grading scale, signatures, comments, QR verification,
 * school fields), then move / hide / remove. Required blocks can't be
 * hidden or removed. Logos open the brand kit through the canvas registry.
 */
import { useStore } from "react-redux";
import { FIELD_LABELS, HEADER_VARIANTS, MAX_TITLE, ROLE_LABELS, previewVerifyInfo, toggleIn } from "../../../vendor/report-card-engine";
import type { Block, HeaderVariant } from "../../../vendor/report-card-engine";
import type { RootState } from "../../../store";
import { useStudio } from "../store/hooks";
import { previewVersion } from "../store/selectors";
import type { StudioDoc } from "../store/studioSlice";
import { useStudioActions, type StudioActions } from "../shell/actionsContext";
import type { InspectorPanelProps } from "../shell/inspectorRegistry";
import { canvasClickRegistry, type CanvasHit } from "../shell/canvasRegistry";
import { stepRegistry } from "../shell/stepRegistry";
import { hideBlock, isRequiredBlock, moveBlock, removeBlock } from "../shell/blockActions";
import { Btn, Pill, Seg, Toggle } from "../ui/controls";
import InfoTip from "../ui/InfoTip";
import { notify } from "../ui/notify";
import Phase6Styles from "../steps/Phase6Styles";
import { GroupTitle, TextField, issuesAt } from "../steps/fields";
import { openBrandKit } from "../steps/designSections";
import { useLiveResult } from "../shell/resultContext";
import { INSPECTOR_STRINGS } from "./strings";

const S = INSPECTOR_STRINGS;
const QR_HEADING_MAX = 60;
const NO_BLOCKS: Block[] = [];
type EditBlock = (label: string, fn: (b: Block, doc: StudioDoc) => void) => boolean;

/** Ask the canvas handlers (the brand kit's image picker) to replace an image, as if it was clicked on the card. */
function pickAsset(asset: string, actions: StudioActions, store: ReturnType<typeof useStore<RootState>>): void {
  const hit: CanvasHit = { kind: "asset", el: null, asset };
  const event = new MouseEvent("click");
  const state = store.getState().studio;
  for (const h of canvasClickRegistry.list()) if (h.handle(hit, { actions, state, event })) return;
  notify.info(S.header.logosInBrand, { actionLabel: S.header.replaceLogo, onAction: () => void openBrandKit(store.getState().studio, actions) });
}

function goToStep(actions: StudioActions, id: string) {
  const i = stepRegistry.list().findIndex((s) => s.id === id);
  if (i >= 0) actions.goStep(i + 1);
}

function HeaderSettings({ b, edit }: { b: Block; edit: EditBlock }) {
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const school = useStudio((s) => s.sample.school);
  return (
    <>
      <div className="rcs-grp">
        <GroupTitle>{S.header.layout}</GroupTitle>
        <div className="rcs-tiles" style={{ gridTemplateColumns: "1fr" }}>
          {HEADER_VARIANTS.map((v) => (
            <button key={v} type="button" className="rcs-tile" aria-pressed={(b.variant || "centered") === v} onClick={() => edit(S.header.variantSet, (x) => (x.variant = v as HeaderVariant))}>
              <b>{S.header.variants[v]}</b>
            </button>
          ))}
        </div>
      </div>
      <Toggle id="rcs6-h-acc" label={S.header.accreditation} checked={!!b.accreditation} onChange={(on) => edit(on ? S.header.accreditationOn : S.header.accreditationOff, (x) => (x.accreditation = on))} />
      <Toggle id="rcs6-h-tag" label={S.header.motto} checked={b.show_tagline !== false} onChange={(on) => edit(on ? S.header.mottoOn : S.header.mottoOff, (x) => (x.show_tagline = on))} />
      <div className="rcs-row">
        <Btn size="sm" onClick={() => pickAsset("logo", actions, store)}>
          {S.header.replaceLogo}
        </Btn>
        <Btn size="sm" onClick={() => pickAsset("accreditation_logo", actions, store)}>
          {S.header.replaceAccreditation}
        </Btn>
      </div>
      <p className="rcs-hint">{S.header.lookInBrand}</p>
      {school ? (
        <div className="rcs-grp">
          <GroupTitle>{S.header.schoolDetails}</GroupTitle>
          <dl className="rcs6-ro">
            {Object.entries(S.header.fields).map(([k, label]) => {
              const v = (school as unknown as Record<string, unknown>)[k];
              return v ? (
                <div key={k} className="contents">
                  <dt>{label}</dt>
                  <dd>{String(v)}</dd>
                </div>
              ) : null;
            })}
          </dl>
          <p className="rcs-hint">{S.header.schoolDetailsNote}</p>
        </div>
      ) : null}
    </>
  );
}

function VerificationSettings({ b, edit }: { b: Block; edit: EditBlock }) {
  const studentId = useStudio((s) => s.view.studentId);
  const card = useStudio((s) => s.view.card);
  const year = useStudio((s) => s.sample.data?.year ?? null);
  const school = useStudio((s) => s.sample.school);
  const version = useStudio((s) => previewVersion(s));
  const v = previewVerifyInfo({ schoolCode: school?.code ?? null, year, annual: card === "year", term: card === "year" ? null : Number(card.slice(1)), studentId: studentId ?? 1, version, base: school?.verify_base ?? null });
  return (
    <>
      <div className="rcs6-callout">
        <b className="inline-flex items-center gap-1">
          {S.verification.requiredTitle} <InfoTip term="qr_verification" />
        </b>
        <span>{S.verification.requiredText}</span>
      </div>
      <div className="rcs-grp">
        <GroupTitle>{S.verification.size}</GroupTitle>
        <Seg small label={S.verification.size} value={b.size || "md"} onChange={(k) => edit(S.verification.sizeChanged, (x) => (x.size = k))} options={(["sm", "md", "lg"] as const).map((k) => ({ value: k, label: S.verification.sizes[k] }))} />
      </div>
      <div className="rcs-grp">
        <GroupTitle>{S.verification.position}</GroupTitle>
        <Seg small label={S.verification.position} value={b.align || "left"} onChange={(k) => edit(S.verification.positionChanged, (x) => (x.align = k))} options={(["left", "center", "right"] as const).map((k) => ({ value: k, label: S.verification.positions[k] }))} />
      </div>
      <TextField label={S.verification.heading} value={b.text || S.verification.defaultHeading} max={QR_HEADING_MAX} onCommit={(t) => edit(S.verification.headingChanged, (x) => (x.text = t))} />
      <Toggle id="rcs6-qr-link" label={S.verification.link} checked={b.show_link !== false} onChange={(on) => edit(on ? S.verification.linkOn : S.verification.linkOff, (x) => (x.show_link = on))} />
      <div className="rcs-grp">
        <GroupTitle term="version">{S.verification.code}</GroupTitle>
        <div className="rcs6-code">
          {v.code}
          <br />
          {v.url}
        </div>
        <p className="rcs-hint">{S.verification.codeNote}</p>
      </div>
    </>
  );
}

function RoleToggles({ b, edit, roles, field, title, changed }: { b: Block; edit: EditBlock; roles: string[]; field: "signatures" | "who"; title: string; changed: string }) {
  const list = b[field] || [];
  return (
    <div className="rcs-grp">
      <GroupTitle>{title}</GroupTitle>
      {roles.map((r) => (
        <Toggle
          key={r}
          id={`rcs6-${field}-${r}`}
          label={ROLE_LABELS[r] || r}
          checked={list.includes(r)}
          onChange={(on) =>
            edit(changed, (x) => {
              const arr = (x[field] = x[field] || []);
              toggleIn(arr, r, on);
            })
          }
        />
      ))}
    </div>
  );
}

function Settings({ b, edit }: { b: Block; edit: EditBlock }) {
  const actions = useStudioActions();
  const tb = useStudio((s) => s.doc?.draft.layout.table);
  const fields = useStudio((s) => s.doc?.draft.structure.fields?.length ?? 0);
  const { issues } = useLiveResult();
  const blocks = useStudio((s) => s.doc?.draft.layout.blocks ?? NO_BLOCKS);
  const index = blocks.findIndex((x) => x.id === b.id);
  const blockIssues = index >= 0 ? issuesAt(issues, `layout.blocks[${index}]`) : [];
  switch (b.type) {
    case "header":
      return <HeaderSettings b={b} edit={edit} />;
    case "title":
      return (
        <>
          <TextField label={S.title.termly} value={b.termly || ""} max={MAX_TITLE} issue={blockIssues.filter((i) => i.path.endsWith(".termly"))} onCommit={(t) => edit(S.title.changed, (x) => (x.termly = t))} />
          <TextField label={S.title.annual} value={b.annual || ""} max={MAX_TITLE} issue={blockIssues.filter((i) => i.path.endsWith(".annual"))} onCommit={(t) => edit(S.title.changed, (x) => (x.annual = t))} />
        </>
      );
    case "identity": {
      const labels = { ...FIELD_LABELS, ...(b.field_labels || {}) };
      return (
        <div className="rcs-grp">
          <GroupTitle>{S.identity.shown}</GroupTitle>
          {Object.keys(FIELD_LABELS).map((f) => (
            <Toggle
              key={f}
              id={`rcs6-if-${f}`}
              label={labels[f]}
              checked={(b.fields || []).includes(f)}
              onChange={(on) =>
                edit(S.identity.changed, (x) => {
                  const arr = (x.fields = x.fields || []);
                  toggleIn(arr, f, on);
                })
              }
            />
          ))}
          <p className="rcs-hint">{S.identity.rename}</p>
        </div>
      );
    }
    case "results_table":
      if (!tb) return null;
      return (
        <>
          <div className="rcs-grp">
            <GroupTitle term="totals_only">{S.results.yearShows}</GroupTitle>
            <Seg
              small
              label={S.results.yearShows}
              value={tb.period_annual ? "totals" : "all"}
              onChange={(v) =>
                edit(v === "all" ? S.results.yearAll : S.results.yearTotals, (_x, d) => {
                  const t = d.draft.layout.table;
                  if (v === "all") delete t.period_annual;
                  else t.period_annual = t.period.filter((k) => ["total", "grade", "class_avg"].includes(k));
                })
              }
              options={[
                { value: "all", label: S.results.same },
                { value: "totals", label: S.results.totals },
              ]}
            />
            <p className="rcs-hint">{S.results.totalsNote}</p>
          </div>
          <Toggle id="rcs6-rt-bands" label={S.results.bands} checked={!!tb.group_bands} onChange={(on) => edit(S.results.bandsChanged, (_x, d) => (d.draft.layout.table.group_bands = on))} />
          <Toggle id="rcs6-rt-result-group" label={S.results.resultGroup} checked={!!tb.result_group} onChange={(on) => edit(S.results.resultGroupChanged, (_x, d) => (d.draft.layout.table.result_group = on))} />
          <div className="rcs-grp">
            <GroupTitle term="not_enrolled">{S.results.notEnrolled}</GroupTitle>
            <Seg
              small
              label={S.results.notEnrolled}
              value={tb.not_enrolled}
              onChange={(v) => edit(S.results.notEnrolledChanged, (_x, d) => (d.draft.layout.table.not_enrolled = v))}
              options={[
                { value: "collapse", label: S.results.collapse },
                { value: "blank", label: S.results.blank },
              ]}
            />
          </div>
          <div className="rcs6-callout">
            <span>{S.results.columnsTip}</span>
          </div>
        </>
      );
    case "decision":
      return (
        <>
          <div className="rcs-grp">
            <GroupTitle>{S.decision.look}</GroupTitle>
            <Seg
              small
              label={S.decision.look}
              value={b.style === "checkboxes" ? "checkboxes" : "statement"}
              onChange={(v) => edit(S.decision.changed, (x) => (x.style = v))}
              options={[
                { value: "checkboxes", label: S.decision.checkboxes },
                { value: "statement", label: S.decision.statement },
              ]}
            />
          </div>
          <Btn size="sm" onClick={() => goToStep(actions, "marks")}>
            {S.decision.options}
          </Btn>
        </>
      );
    case "grading_scale":
    case "signatures":
      return <RoleToggles b={b} edit={edit} roles={Object.keys(ROLE_LABELS)} field="signatures" title={S.signatures.title} changed={S.signatures.changed} />;
    case "comments":
      return <RoleToggles b={b} edit={edit} roles={["class_teacher", "head_teacher"]} field="who" title={S.comments.who} changed={S.comments.changed} />;
    case "verification":
      return <VerificationSettings b={b} edit={edit} />;
    case "custom_fields":
      return <p className="rcs-hint">{fields ? S.customFields.count(fields) : S.customFields.none}</p>;
    case "deliberation":
      return (
        <p className="rcs-hint inline-flex items-center gap-1">
          {S.fillsItself} <InfoTip term="deliberation" />
        </p>
      );
    default:
      return <p className="rcs-hint">{S.fillsItself}</p>;
  }
}

export default function BlockSettingsPanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const b = useStudio((s) => s.doc?.draft.layout.blocks.find((z) => z.id === selection?.id) ?? null);
  const readOnly = useStudio((s) => s.readOnly);
  if (!b) return null;
  const required = isRequiredBlock(b.type);
  const doc = () => store.getState().studio.doc;
  const edit: EditBlock = (label, fn) =>
    actions.edit(label, (d) => {
      const x = d.draft.layout.blocks.find((z) => z.id === b.id);
      if (x) fn(x, d);
    });
  return (
    <div className="rcs6-settings" aria-disabled={readOnly}>
      <Phase6Styles />
      <Settings b={b} edit={edit} />
      <div className="rcs-row">
        <Btn size="sm" onClick={() => moveBlock(actions, doc(), b.id, -1)}>
          {S.moveUp}
        </Btn>
        <Btn size="sm" onClick={() => moveBlock(actions, doc(), b.id, 1)}>
          {S.moveDown}
        </Btn>
        {required ? (
          <Pill tone="mute">{S.required}</Pill>
        ) : (
          <>
            <Btn size="sm" onClick={() => hideBlock(actions, doc(), b.id, !b.hidden)}>
              {b.hidden ? S.show : S.hide}
            </Btn>
            <Btn size="sm" variant="ghost" onClick={() => removeBlock(actions, doc(), b.id)}>
              {S.remove}
            </Btn>
          </>
        )}
      </div>
    </div>
  );
}
