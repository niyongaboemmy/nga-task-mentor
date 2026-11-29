/**
 * Guide steps (extension point). The shell numbers registered steps by
 * `order`; the store keeps the 1-based position (state.step). Registering a
 * step with an existing id replaces it, so the guided-steps feature can
 * swap in richer bodies without touching the shell.
 */
import type { ComponentType } from "react";
import type { Device, StudioState } from "../store/studioSlice";
import type { StudioActions } from "./actionsContext";
import { createRegistry } from "./createRegistry";

export interface StudioStepProps {
  /** 1-based position of this step. */
  index: number;
  total: number;
}

export interface StudioStep {
  id: string;
  order: number;
  /** Short name in the step pills ("Marks"). */
  label: string;
  /** Guide header ("How marks are worked out"). */
  title: string;
  text: string;
  Body: ComponentType<StudioStepProps>;
  /** Glossary key for an info icon beside the title. */
  glossary?: string;
  /** Switch the canvas to this device when the step opens (e.g. print while designing). */
  device?: Device;
  /** Tick in the step pill; default: steps before the current one. */
  isDone?: (s: StudioState) => boolean;
  /** Replace the guide footer's primary button (e.g. "Publish…" on the last step). */
  primary?: { label: string; run: (actions: StudioActions) => void };
}

export const stepRegistry = createRegistry<StudioStep>((a, b) => a.order - b.order);
export const registerStep = (step: StudioStep) => stepRegistry.register(step);
export const useSteps = () => stepRegistry.useItems();
