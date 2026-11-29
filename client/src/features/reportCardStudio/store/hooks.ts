import { useDispatch, useSelector, type TypedUseSelectorHook } from "react-redux";
import type { AppDispatch, RootState } from "../../../store";
import type { StudioState } from "./studioSlice";

export const useStudioDispatch: () => AppDispatch = useDispatch;
export const useAppSelector: TypedUseSelectorHook<RootState> = useSelector;

/** Select from the studio slice only. Pass shallowEqual when the selector builds a new object. */
export function useStudio<T>(select: (s: StudioState) => T, equalityFn?: (a: T, b: T) => boolean): T {
  return useSelector((root: RootState) => select(root.studio), equalityFn);
}
