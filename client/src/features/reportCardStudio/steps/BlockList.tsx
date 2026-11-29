/* eslint-disable react-refresh/only-export-components -- the list and its scroll helper belong together */
/**
 * The blocks on the card as a reorderable list (dnd-kit): drag by the
 * handle with a pointer, or focus the handle and use Space + arrows; Alt +
 * arrows move a focused row too. Rows animate to their new place (FLIP,
 * 220 ms spring, instant when motion is reduced). Required blocks show a
 * pill instead of the hide button.
 */
import { useState } from "react";
import { useStore } from "react-redux";
import { motion } from "framer-motion";
import { DndContext, DragOverlay, KeyboardSensor, PointerSensor, closestCenter, useDraggable, useDroppable, useSensor, useSensors } from "@dnd-kit/core";
import type { DragEndEvent, DragStartEvent } from "@dnd-kit/core";
import { Eye, EyeOff, GripVertical } from "lucide-react";
import { BLOCKS } from "../../../vendor/report-card-engine";
import type { Block } from "../../../vendor/report-card-engine";
import type { RootState } from "../../../store";
import { useStudio } from "../store/hooks";
import { useStudioActions } from "../shell/actionsContext";
import { dropBlock, hideBlock, isRequiredBlock, moveBlock } from "../shell/blockActions";
import { Pill } from "../ui/controls";
import { useMotionSafe } from "../ui/motion";
import { GUIDE_STRINGS } from "./strings";

const S = GUIDE_STRINGS.design;
const nameOf = (b: Pick<Block, "type">) => BLOCKS[b.type] || b.type;

/** Scroll the card to a block (selection from the list). */
export function scrollToBlock(id: string) {
  const el = document.querySelector<HTMLElement>(`#rcs-canvas-scroll [data-block="${CSS.escape(id)}"]`);
  el?.scrollIntoView({ block: "center", behavior: matchMedia("(prefers-reduced-motion: reduce)").matches ? "auto" : "smooth" });
}

function Row({ b, selected, readOnly }: { b: Block; selected: boolean; readOnly: boolean }) {
  const actions = useStudioActions();
  const store = useStore<RootState>();
  const m = useMotionSafe();
  const name = nameOf(b);
  const drag = useDraggable({ id: b.id, disabled: readOnly });
  const drop = useDroppable({ id: b.id });
  const setRef = (el: HTMLLIElement | null) => {
    drag.setNodeRef(el);
    drop.setNodeRef(el);
  };
  const cls = [selected ? "on" : "", b.hidden ? "off" : "", drop.isOver && !drag.isDragging ? "over" : "", drag.isDragging ? "dragging" : ""].filter(Boolean).join(" ");
  return (
    <motion.li
      ref={setRef}
      layout={m.reduce ? false : "position"}
      transition={{ type: "spring", stiffness: 500, damping: 40 }}
      className={cls}
      onKeyDown={(e) => {
        if (!e.altKey || (e.key !== "ArrowUp" && e.key !== "ArrowDown")) return;
        e.preventDefault();
        e.stopPropagation();
        moveBlock(actions, store.getState().studio.doc, b.id, e.key === "ArrowUp" ? -1 : 1);
      }}
    >
      <button type="button" className="grip" aria-label={S.dragHandle(name)} title={S.dragHint} disabled={readOnly} {...drag.attributes} {...drag.listeners}>
        <GripVertical size={14} aria-hidden="true" />
      </button>
      <button
        type="button"
        className="bn"
        aria-current={selected ? "true" : undefined}
        onClick={() => {
          actions.select({ type: "block", id: b.id });
          scrollToBlock(b.id);
        }}
      >
        {name}
      </button>
      {isRequiredBlock(b.type) ? (
        <span title={S.requiredTitle}>
          <Pill tone="mute">{S.required}</Pill>
        </span>
      ) : (
        <button
          type="button"
          className="eye"
          aria-label={b.hidden ? S.show(name) : S.hide(name)}
          title={b.hidden ? S.show(name) : S.hide(name)}
          aria-pressed={!b.hidden}
          disabled={readOnly}
          onClick={() => hideBlock(actions, store.getState().studio.doc, b.id, !b.hidden)}
        >
          {b.hidden ? <EyeOff size={14} aria-hidden="true" /> : <Eye size={14} aria-hidden="true" />}
        </button>
      )}
    </motion.li>
  );
}

export default function BlockList() {
  const actions = useStudioActions();
  const blocks = useStudio((s) => s.doc?.draft.layout.blocks ?? null);
  const selection = useStudio((s) => s.selection);
  const readOnly = useStudio((s) => s.readOnly);
  const [active, setActive] = useState<Block | null>(null);
  const sensors = useSensors(useSensor(PointerSensor, { activationConstraint: { distance: 4 } }), useSensor(KeyboardSensor));
  if (!blocks) return null;

  const find = (id: unknown) => blocks.find((b) => b.id === String(id));
  const onStart = (e: DragStartEvent) => setActive(find(e.active.id) || null);
  const onEnd = (e: DragEndEvent) => {
    setActive(null);
    const from = blocks.findIndex((b) => b.id === String(e.active.id));
    const to = e.over ? blocks.findIndex((b) => b.id === String(e.over!.id)) : -1;
    if (from < 0 || to < 0 || from === to) return;
    dropBlock(actions, blocks[from].id, blocks[to].id, from < to);
  };

  return (
    <DndContext
      sensors={sensors}
      collisionDetection={closestCenter}
      onDragStart={onStart}
      onDragEnd={onEnd}
      onDragCancel={() => setActive(null)}
      accessibility={{
        screenReaderInstructions: { draggable: S.reorderHelp },
        announcements: {
          onDragStart: ({ active: a }) => S.pickedUp(nameOf(find(a.id) || { type: "header" })),
          onDragOver: ({ active: a, over }) => (over ? S.movedOver(nameOf(find(a.id) || { type: "header" }), nameOf(find(over.id) || { type: "header" })) : undefined),
          onDragEnd: ({ active: a }) => S.dropped(nameOf(find(a.id) || { type: "header" })),
          onDragCancel: () => S.cancelled,
        },
      }}
    >
      <ul className="rcs6-blist" aria-label={S.blocks}>
        {blocks.map((b) => (
          <Row key={b.id} b={b} selected={selection?.type === "block" && selection.id === b.id} readOnly={readOnly} />
        ))}
      </ul>
      <DragOverlay dropAnimation={null}>
        {active ? (
          <div className="rcs6-dragghost">
            <GripVertical size={14} aria-hidden="true" /> {nameOf(active)}
          </div>
        ) : null}
      </DragOverlay>
    </DndContext>
  );
}
