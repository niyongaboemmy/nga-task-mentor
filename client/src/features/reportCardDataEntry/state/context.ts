import { createContext, useContext } from "react";
import type { DataEntryController } from "./useDataEntry";

/** The data-entry controller shared by the grid, drawer, card fill-in and phone views. */
export const DataEntryContext = createContext<DataEntryController | null>(null);

export function useEntry(): DataEntryController {
  const c = useContext(DataEntryContext);
  if (!c) throw new Error("useEntry() must be used inside <DataEntryContext.Provider>");
  return c;
}
