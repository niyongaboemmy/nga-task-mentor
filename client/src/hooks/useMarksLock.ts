import { useEffect, useMemo, useState } from "react";
import axios from "../utils/axiosConfig";

/**
 * Which marks are closed because an approved or published report card holds
 * them (server: services/approvalLock.ts, which also refuses the change).
 * Screens use it to show those marks read-only instead of failing at save.
 *
 * If the lock can't be read, nothing is shown as locked: the server decides.
 */
export type LockKind = "quiz" | "assignment" | "manual";

export interface MarksLock {
  kind: LockKind;
  id: number;
  cards: number;
  published: number;
  /** "Term 1 2026 - 2027" */
  periods: string[];
  mis_ids: number[];
  local_ids: number[];
}

type Item = { kind: LockKind; id: number };
const keyOf = (kind: LockKind, id: number) => `${kind}:${id}`;
const MAX = 300;

// Rows of a list each ask for their own lock: the asks of one moment share a request.
let queue = new Map<string, Array<(l: MarksLock | null) => void>>();
let timer: ReturnType<typeof setTimeout> | null = null;

async function flush() {
  const batch = queue;
  queue = new Map();
  timer = null;
  const keys = [...batch.keys()];
  for (let i = 0; i < keys.length; i += MAX) {
    const part = keys.slice(i, i + MAX);
    let locks: MarksLock[] = [];
    try {
      const res = await axios.get("/report-cards/marks-lock", { params: { items: part.join(",") } });
      locks = res?.data?.data?.locks ?? [];
    } catch {
      // Shown as open; the server still refuses a change to a locked mark.
    }
    const found = new Map(locks.map((l) => [keyOf(l.kind, l.id), l]));
    for (const k of part) batch.get(k)!.forEach((done) => done(found.get(k) ?? null));
  }
}

export const fetchMarksLock = (kind: LockKind, id: number): Promise<MarksLock | null> =>
  new Promise((resolve) => {
    const k = keyOf(kind, id);
    queue.set(k, [...(queue.get(k) ?? []), resolve]);
    timer ??= setTimeout(() => void flush(), 15);
  });

/** The locks of a list of assessments, by "kind:id". */
export function useMarksLocks(items: Item[], enabled = true) {
  const wanted = useMemo(() => [...new Set(items.filter((i) => i.id > 0).map((i) => keyOf(i.kind, i.id)))].sort().join(","), [items]);
  const [locks, setLocks] = useState<Map<string, MarksLock>>(new Map());
  const [loading, setLoading] = useState(false);
  useEffect(() => {
    if (!enabled || !wanted) {
      setLocks(new Map());
      setLoading(false);
      return;
    }
    let live = true;
    setLoading(true);
    const asks = wanted.split(",").map((k) => {
      const [kind, id] = k.split(":");
      return fetchMarksLock(kind as LockKind, Number(id));
    });
    void Promise.all(asks).then((all) => {
      if (!live) return;
      setLocks(new Map(all.filter((l): l is MarksLock => !!l).map((l) => [keyOf(l.kind, l.id), l])));
      setLoading(false);
    });
    return () => {
      live = false;
    };
  }, [wanted, enabled]);
  return { loading, lockOf: (kind: LockKind, id: number): MarksLock | null => locks.get(keyOf(kind, id)) ?? null };
}

/** One assessment's lock, and whether a student's mark on it is closed. */
export function useMarksLock(kind: LockKind, id: number | null | undefined, enabled = true) {
  const items = useMemo<Item[]>(() => (id ? [{ kind, id }] : []), [kind, id]);
  const { lockOf, loading } = useMarksLocks(items, enabled);
  const lock = id ? lockOf(kind, id) : null;
  return {
    lock,
    loading,
    /** By Task Mentor account id (submissions, quizzes, practicals). */
    localLocked: (studentId: unknown) => !!lock && lock.local_ids.includes(Number(studentId)),
    /** By MIS id (recorded marks, class lists). */
    misLocked: (studentId: unknown) => !!lock && lock.mis_ids.includes(Number(studentId)),
  };
}

export const lockWord = (lock: Pick<MarksLock, "published">) => (lock.published > 0 ? "Published" : "Approved");
/** One line: why this can't be changed, and what would open it again. */
export const lockReason = (lock: MarksLock) =>
  `${lockWord(lock)} on ${lock.cards} report card${lock.cards === 1 ? "" : "s"} (${lock.periods.join(", ")}). To change it, return ${lock.cards === 1 ? "that card" : "those cards"} to draft first.`;
