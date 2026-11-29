/* eslint-disable react-refresh/only-export-components -- the registry and its renderer belong together */
/**
 * Design-step sections (extension point owned by the brand kit). The guide's
 * Design step renders <DesignSections/> under its own controls; features add
 * sections with registerDesignSection().
 *
 * Until the Design step renders them itself, attachDesignSections() wraps
 * whatever step is registered with id "design" so the sections still show.
 * A step body that renders <DesignSections/> itself opts out with
 * markRendersDesignSections(Body), so nothing shows twice.
 */
import type { ComponentType } from "react";
import { createRegistry } from "../shell/createRegistry";
import { stepRegistry, type StudioStep, type StudioStepProps } from "../shell/stepRegistry";

export interface DesignSection {
  id: string;
  order?: number;
  Component: ComponentType;
}

export const designSectionRegistry = createRegistry<DesignSection>((a, b) => (a.order ?? 100) - (b.order ?? 100));
export const registerDesignSection = (s: DesignSection) => designSectionRegistry.register(s);

export function DesignSections() {
  const sections = designSectionRegistry.useItems();
  if (!sections.length) return null;
  return (
    <>
      {sections.map((s) => (
        <s.Component key={s.id} />
      ))}
    </>
  );
}

const optedOut = new WeakSet<ComponentType<StudioStepProps>>();
const wrappers = new WeakSet<ComponentType<StudioStepProps>>();
const wrapped = new WeakMap<ComponentType<StudioStepProps>, ComponentType<StudioStepProps>>();

/** Call with a Design step body that renders <DesignSections/> itself. */
export function markRendersDesignSections(Body: ComponentType<StudioStepProps>): void {
  optedOut.add(Body);
}

function wrap(Body: ComponentType<StudioStepProps>): ComponentType<StudioStepProps> {
  const hit = wrapped.get(Body);
  if (hit) return hit;
  function DesignWithSections(props: StudioStepProps) {
    return (
      <>
        <Body {...props} />
        <DesignSections />
      </>
    );
  }
  wrappers.add(DesignWithSections);
  wrapped.set(Body, DesignWithSections);
  return DesignWithSections;
}

/** Keep the registered "design" step showing the design sections. Returns a stop function. */
export function attachDesignSections(stepId = "design"): () => void {
  let scheduled = false;
  const check = () => {
    scheduled = false;
    const step: StudioStep | undefined = stepRegistry.get(stepId);
    if (!step || wrappers.has(step.Body) || optedOut.has(step.Body)) return;
    stepRegistry.register({ ...step, Body: wrap(step.Body) });
  };
  const schedule = () => {
    if (scheduled) return;
    scheduled = true;
    // Never re-register inside another registration's notification.
    queueMicrotask(check);
  };
  check();
  return stepRegistry.subscribe(schedule);
}
