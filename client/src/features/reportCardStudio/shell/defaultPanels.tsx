/* eslint-disable react-refresh/only-export-components -- panels are registered, not exported */
/**
 * Built-in properties panels: suggestions and shortcuts (nothing selected),
 * block, column, line, result and text. Other features add panels with
 * registerInspectorPanel; a panel with the same id replaces one of these.
 */
import { AnimatePresence, motion } from "framer-motion";
import { BLOCKS, LEADING, METRICS, SUMMARY, TRAILING, headerRuleWidth, resolveTheme } from "../../../vendor/report-card-engine";
import type { Theme } from "../../../vendor/report-card-engine";
import { useStudio } from "../store/hooks";
import type { StudioSelection } from "../store/studioSlice";
import { useStudioActions } from "./actionsContext";
import { useLiveResult } from "./resultContext";
import { registerInspectorPanel, type InspectorPanelProps } from "./inspectorRegistry";
import { hideBlock, isRequiredBlock, moveBlock, removeBlock } from "./blockActions";
import { Btn, Kbd, Pill, Seg, Toggle } from "../ui/controls";
import { useMotionSafe } from "../ui/motion";
import { notify } from "../ui/notify";
import { STUDIO_STRINGS as T } from "../ui/strings";
import { STEP_STRINGS } from "./stepStrings";

const P = STEP_STRINGS.panels;
type Lane = "leading" | "period" | "period_annual" | "annual" | "trailing" | "summary";

function SuggestionsPanel() {
  const actions = useStudioActions();
  const { suggestions } = useLiveResult();
  const m = useMotionSafe();
  const fixable = suggestions.filter((s) => s.fix);
  const bad = suggestions.some((s) => s.level === "bad");
  return (
    <div className="rcs-grp">
      <h3>
        {T.props.suggestions}
        <Pill tone={bad ? "bad" : suggestions.length ? undefined : "ok"}>{suggestions.length || T.props.allGood}</Pill>
      </h3>
      {suggestions.length ? (
        <div className="rcs-list">
          <AnimatePresence initial={false}>
            {suggestions.map((s) => (
              <motion.div key={s.id} className="rcs-item" exit={{ opacity: 0, height: 0 }} transition={m.t(0.2)}>
                <span className={`st ${s.level}`}>{s.level === "bad" ? "!" : s.level === "warn" ? "•" : "i"}</span>
                <div>
                  <b>{s.text}</b>
                  <small>{s.detail}</small>
                </div>
                {s.fix ? (
                  <Btn size="sm" onClick={() => actions.applyFix(s.fix!)}>
                    {s.fix.label}
                  </Btn>
                ) : (
                  <span />
                )}
              </motion.div>
            ))}
          </AnimatePresence>
          {fixable.length > 1 ? (
            <Btn block onClick={() => actions.applyFixes(fixable.map((s) => s.fix!))}>
              {T.props.applyAll(fixable.length)}
            </Btn>
          ) : null}
        </div>
      ) : (
        <p className="rcs-hint">{T.props.nothingToFix}</p>
      )}
    </div>
  );
}

function ShortcutsPanel() {
  return (
    <div className="rcs-grp">
      <h3>{T.props.shortcuts}</h3>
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
    </div>
  );
}

function BlockPanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  const doc = useStudio((s) => s.doc);
  const b = doc?.draft.layout.blocks.find((z) => z.id === selection?.id);
  if (!b) return null;
  const required = isRequiredBlock(b.type);
  return (
    <div className="rcs-row">
      <Btn size="sm" onClick={() => moveBlock(actions, doc, b.id, -1)}>
        {T.canvas.moveUp}
      </Btn>
      <Btn size="sm" onClick={() => moveBlock(actions, doc, b.id, 1)}>
        {T.canvas.moveDown}
      </Btn>
      {required ? (
        <Pill tone="mute">{T.props.required}</Pill>
      ) : (
        <>
          <Btn size="sm" onClick={() => hideBlock(actions, doc, b.id, !b.hidden)}>
            {b.hidden ? T.props.show : T.canvas.hide}
          </Btn>
          <Btn size="sm" variant="ghost" onClick={() => removeBlock(actions, doc, b.id)}>
            {T.props.remove}
          </Btn>
        </>
      )}
    </div>
  );
}

function laneOptions(lane: Lane, comps: Array<{ code: string; label: string }>): Array<[string, string]> {
  const base = Object.entries(METRICS).map(([k, v]) => [k, v.name] as [string, string]);
  if (lane === "period" || lane === "period_annual") return [...comps.map((k) => [`comp:${k.code}`, `${k.code} · ${k.label}`] as [string, string]), ...base];
  if (lane === "annual") return base;
  if (lane === "leading") return Object.entries(LEADING);
  if (lane === "trailing") return Object.entries(TRAILING);
  return Object.entries(SUMMARY);
}

const parseColumn = (sel: StudioSelection | null) => {
  const [lane, i] = String(sel?.id || "").split(":");
  return { lane: lane as Lane, i: Number(i) };
};

function ColumnPanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft);
  if (!draft) return null;
  const { lane, i } = parseColumn(selection);
  const arr = (draft.layout.table[lane] as string[] | undefined) || [];
  const key = arr[i];
  if (key == null) return null;
  const opts = laneOptions(lane, draft.structure.components);
  const fmtKey = key.startsWith("comp:") ? "comp" : key;
  const lanePath = (d: typeof draft) => {
    const t = d.layout.table;
    if (lane === "period_annual" && !t.period_annual) t.period_annual = [...t.period];
    return t[lane] as string[];
  };
  const select = (n: number) => actions.select({ type: "column", id: `${lane}:${n}` });
  return (
    <>
      <div className="rcs-grp">
        <h3>{P.shows}</h3>
        <select aria-label={P.shows} value={key} onChange={(e) => actions.edit(P.columnChanged, (d) => (lanePath(d.draft)[i] = e.target.value))}>
          {opts.map(([v, l]) => (
            <option key={v} value={v}>
              {l}
            </option>
          ))}
        </select>
      </div>
      {!key.startsWith("comp:") ? (
        <div className="rcs-grp">
          <h3>{P.heading}</h3>
          <input
            type="text"
            aria-label={P.heading}
            defaultValue={draft.layout.labels[key] || ""}
            key={`${lane}:${i}:${key}`}
            maxLength={40}
            onBlur={(e) => {
              const v = e.target.value.trim();
              if (v && v !== draft.layout.labels[key]) actions.edit(P.headingChanged, (d) => (d.draft.layout.labels[key] = v));
            }}
            onKeyDown={(e) => e.key === "Enter" && (e.target as HTMLInputElement).blur()}
          />
        </div>
      ) : null}
      {["total", "pct", "class_avg", "comp"].includes(fmtKey) ? (
        <div className="rcs-grp">
          <h3>{P.format}</h3>
          <Seg
            small
            label={P.format}
            value={draft.layout.table.formats?.[fmtKey] || ""}
            onChange={(v) => actions.edit(P.formatChanged, (d) => (d.draft.layout.table.formats = { ...d.draft.layout.table.formats, [fmtKey]: v }))}
            options={Object.entries(P.formats).map(([value, label]) => ({ value, label }))}
          />
        </div>
      ) : null}
      <div className="rcs-row">
        <Btn
          size="sm"
          disabled={i === 0}
          onClick={() => {
            if (actions.edit(T.props.columnMoved, (d) => {
              const a = lanePath(d.draft);
              [a[i - 1], a[i]] = [a[i], a[i - 1]];
            }))
              select(i - 1);
          }}
        >
          {T.props.moveLeft}
        </Btn>
        <Btn
          size="sm"
          disabled={i === arr.length - 1}
          onClick={() => {
            if (actions.edit(T.props.columnMoved, (d) => {
              const a = lanePath(d.draft);
              [a[i + 1], a[i]] = [a[i], a[i + 1]];
            }))
              select(i + 1);
          }}
        >
          {T.props.moveRight}
        </Btn>
        <Btn
          size="sm"
          variant="ghost"
          onClick={() => {
            actions.select(null);
            actions.edit(T.props.columnRemoved, (d) => lanePath(d.draft).splice(i, 1));
          }}
        >
          {T.props.remove}
        </Btn>
      </div>
      <div className="rcs-grp">
        <h3>{P.addNext}</h3>
        <select
          aria-label={P.addNext}
          value=""
          onChange={(e) => {
            const v = e.target.value;
            if (v) actions.edit(P.columnAdded, (d) => lanePath(d.draft).splice(i + 1, 0, v));
          }}
        >
          <option value="">{P.choose}</option>
          {opts
            .filter(([v]) => !arr.includes(v))
            .map(([v, l]) => (
              <option key={v} value={v}>
                {l}
              </option>
            ))}
        </select>
      </div>
    </>
  );
}

const LINE_DEFS: Record<string, { w: keyof Theme; style: keyof Theme; color: keyof Theme; styles: string[]; max: number; step: number }> = {
  title_rule: { w: "title_rule_w", style: "title_rule_style", color: "title_rule_color", styles: ["solid", "double", "dashed", "dotted"], max: 8, step: 0.5 },
  header_rule: { w: "header_rule_w", style: "header_rule_style", color: "header_rule_color", styles: ["solid", "double", "dashed", "dotted"], max: 8, step: 0.5 },
  table: { w: "table_w", style: "table_style", color: "rule", styles: ["solid", "dashed", "dotted"], max: 3, step: 0.25 },
  box: { w: "box_w", style: "box_style", color: "rule", styles: ["solid", "dashed", "dotted"], max: 4, step: 0.25 },
};

function LinePanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  const draft = useStudio((s) => s.doc?.draft);
  const brand = useStudio((s) => s.doc?.brand);
  const scope = useStudio((s) => s.scope);
  const key = selection?.id || "";
  const L = LINE_DEFS[key];
  if (!draft || !L) return null;
  const th = resolveTheme(draft, { brand });
  let w = Number(th[L.w]);
  if (key === "header_rule" && w === -1) w = headerRuleWidth(draft.layout.blocks.find((b) => b.type === "header"), th);
  const color = String(th[L.color] || th.rule);
  const set = (label: string, patch: Partial<Theme>, opts?: { key?: string; quiet?: boolean }) => actions.editTheme(label, (t) => Object.assign(t, patch), opts);
  const unset = (label: string, keys: Array<keyof Theme>) => actions.editTheme(label, (t) => keys.forEach((k) => delete t[k]));
  return (
    <div className="grid gap-3">
      <p className="rcs-hint">{P.appliesTo(scope === "card" ? T.scope.card.toLowerCase() : T.scope.school.toLowerCase())}</p>
      <div className="rcs-slider">
        <label htmlFor="rcs-ln-w">
          <span>
            {T.props.thickness}
            {w === 0 ? ` · ${T.props.hidden}` : ""}
          </span>
        </label>
        <input
          id="rcs-ln-w"
          type="range"
          min={0}
          max={L.max}
          step={L.step}
          value={w}
          onChange={(e) => set(P.lineChanged, { [L.w]: Number(e.target.value) } as Partial<Theme>, { key: `line:${key}`, quiet: true })}
          onPointerUp={() => notify.undo(P.lineChanged, actions.undo)}
          onKeyUp={(e) => e.key.startsWith("Arrow") && notify.undo(P.lineChanged, actions.undo)}
        />
        <output htmlFor="rcs-ln-w">{w}px</output>
      </div>
      <div className="rcs-row">
        <span className="grow">{T.props.style}</span>
        <Seg small label={T.props.style} value={String(th[L.style])} onChange={(v) => set(`${P.styles[v]} lines`, { [L.style]: v } as Partial<Theme>)} options={L.styles.map((s) => ({ value: s, label: P.styles[s] }))} />
      </div>
      <div className="rcs-row">
        <label className="grow" htmlFor="rcs-ln-c">
          {T.props.colour}
          {L.color === "rule" ? <small className="rcs-hint block text-[11px]">{P.sharedColour}</small> : null}
        </label>
        <input id="rcs-ln-c" type="color" value={color} onChange={(e) => set(P.lineColour, { [L.color]: e.target.value } as Partial<Theme>, { key: `lc:${key}`, quiet: true })} onBlur={() => notify.undo(P.lineColour, actions.undo)} className="h-8 w-11 cursor-pointer rounded-full border border-[var(--line)] bg-[var(--raised)] p-0.5" />
        <input type="text" aria-label={`${T.props.colour} (hex)`} value={color} onChange={(e) => /^#[0-9a-fA-F]{6}$/.test(e.target.value) && set(P.lineColour, { [L.color]: e.target.value } as Partial<Theme>)} className="w-24 font-mono text-xs" />
      </div>
      {key === "table" ? (
        <>
          <div className="rcs-row">
            <span className="grow">{P.pattern}</span>
            <Seg small label={P.pattern} value={th.borders} onChange={(v) => set(`${P.patterns[v]} lines`, { borders: v })} options={(["full", "h", "none"] as const).map((v) => ({ value: v, label: P.patterns[v] }))} />
          </div>
          <Toggle id="rcs-ln-st" label={P.striped} checked={th.striped} onChange={(on) => set(P.striped, { striped: on })} />
        </>
      ) : null}
      {key === "box" ? (
        <div className="rcs-slider">
          <label htmlFor="rcs-ln-r">
            <span>{P.rounded}</span>
          </label>
          <input id="rcs-ln-r" type="range" min={0} max={16} step={1} value={th.box_radius} onChange={(e) => set(P.rounded, { box_radius: Number(e.target.value) }, { key: "box_radius", quiet: true })} onPointerUp={() => notify.undo(P.rounded, actions.undo)} />
          <output htmlFor="rcs-ln-r">{th.box_radius}px</output>
        </div>
      ) : null}
      <div className="rcs-row">
        {w ? (
          <Btn size="sm" onClick={() => set(P.lineHidden, { [L.w]: 0 } as Partial<Theme>)}>
            {T.props.hideLine}
          </Btn>
        ) : (
          <Btn size="sm" onClick={() => unset(P.lineDefault, [L.w])}>
            {T.props.showLine}
          </Btn>
        )}
        <Btn size="sm" variant="ghost" onClick={() => unset(P.lineDefault, [L.w, L.style])}>
          {P.lineDefault}
        </Btn>
      </div>
      <p className="rcs-hint">{T.props.lineHint}</p>
    </div>
  );
}

function CellPanel({ selection }: InspectorPanelProps) {
  const actions = useStudioActions();
  return (
    <>
      <div className="rcs-explain">{selection?.id}</div>
      <p className="rcs-hint">{T.props.resultNote}</p>
      <Btn size="sm" onClick={() => actions.goStep(2)}>
        {P.toMarks}
      </Btn>
    </>
  );
}

function TextPanel() {
  return (
    <dl className="rcs-kv">
      <dt>
        <Kbd>Enter</Kbd>
      </dt>
      <dd>{T.props.enterSaves}</dd>
      <dt>
        <Kbd>Esc</Kbd>
      </dt>
      <dd>{T.props.escCancels}</dd>
    </dl>
  );
}

let registered = false;
export function registerDefaultPanels(): void {
  if (registered) return;
  registered = true;
  registerInspectorPanel({ id: "core.suggestions", when: "none", order: 10, Component: SuggestionsPanel });
  registerInspectorPanel({ id: "core.shortcuts", when: "none", order: 90, Component: ShortcutsPanel });
  registerInspectorPanel({
    id: "core.block",
    when: "block",
    order: 90,
    header: (sel, st) => {
      const b = st.doc?.draft.layout.blocks.find((z) => z.id === sel?.id);
      return b ? { eyebrow: T.props.block, title: BLOCKS[b.type] || b.type, text: T.props.blockHint, glossary: b.type === "verification" ? "qr_verification" : b.type === "deliberation" ? "deliberation" : undefined } : null;
    },
    Component: BlockPanel,
  });
  registerInspectorPanel({
    id: "core.column",
    when: "column",
    order: 10,
    header: (sel, st) => {
      const { lane, i } = parseColumn(sel);
      const draft = st.doc?.draft;
      const key = draft ? ((draft.layout.table[lane] as string[] | undefined) || [])[i] : undefined;
      if (!draft || key == null) return null;
      const name = laneOptions(lane, draft.structure.components).find(([v]) => v === key)?.[1] || key;
      const glossary = key === "class_avg" ? "class_average" : undefined;
      return { eyebrow: `${T.props.column} · ${T.props.lanes[lane] || lane}`, title: name, text: lane === "period" ? P.shownEachTerm : P.shownOnce, glossary };
    },
    Component: ColumnPanel,
  });
  registerInspectorPanel({
    id: "core.line",
    when: "line",
    order: 10,
    header: (sel) => ({ eyebrow: T.props.line, title: (T.lines as Record<string, string>)[sel?.id || ""] || T.props.line, glossary: "brand_scope" }),
    Component: LinePanel,
  });
  registerInspectorPanel({ id: "core.cell", when: "cell", order: 10, header: (sel) => ({ eyebrow: T.props.result, title: sel?.meta?.text || T.props.result, text: T.props.resultHint }), Component: CellPanel });
  registerInspectorPanel({ id: "core.text", when: "text", order: 10, header: () => ({ eyebrow: T.props.text, title: T.props.textTitle, text: T.props.textHint }), Component: TextPanel });
}
