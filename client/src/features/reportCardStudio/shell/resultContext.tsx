/* eslint-disable react-refresh/only-export-components -- provider and hook belong together */
import { createContext, useContext, type ReactNode } from "react";
import { useStudioResult, type StudioResult } from "../hooks/useStudioResult";

const Ctx = createContext<StudioResult | null>(null);

/** Computes the live preview once for the whole Studio (canvas, panels, checklist share it). */
export function StudioResultProvider({ children }: { children: ReactNode }) {
  const res = useStudioResult();
  return <Ctx.Provider value={res}>{children}</Ctx.Provider>;
}

/** The live ResultSet, validation issues, suggestions and problem count. */
export function useLiveResult(): StudioResult {
  const v = useContext(Ctx);
  if (!v) throw new Error("useLiveResult must be used inside StudioResultProvider");
  return v;
}
