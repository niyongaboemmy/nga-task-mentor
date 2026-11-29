/**
 * GET /api/report-card-templates/class-templates: which template and
 * version each class's term and year cards use (any staff member). Batched
 * per page and cached for a minute; any failure (Studio off, no access)
 * resolves to an empty map so the page simply shows no chip.
 */
import { useEffect, useState } from "react";
import axios from "../../../utils/axiosConfig";

export interface ClassTemplateRef {
  template_id: number;
  template_name: string;
  version: number;
  version_id: number;
  card_kind: "termly" | "annual" | "any";
  /** The converted "School card": the class still prints the legacy card. */
  legacy: boolean;
}

export interface ClassTemplates {
  class_group_id: number;
  termly: ClassTemplateRef | null;
  annual: ClassTemplateRef | null;
}

const TTL_MS = 60_000;
const cache = new Map<string, { at: number; value: Promise<Map<number, ClassTemplates>> }>();

export function loadClassTemplates(ids: number[]): Promise<Map<number, ClassTemplates>> {
  const key = [...new Set(ids)].sort((a, b) => a - b).join(",");
  if (!key) return Promise.resolve(new Map());
  const hit = cache.get(key);
  if (hit && Date.now() - hit.at < TTL_MS) return hit.value;
  const value = axios
    .get<{ classes?: ClassTemplates[] }>("/report-card-templates/class-templates", { params: { class_group_ids: key } })
    .then((r) => new Map((r.data?.classes ?? []).map((c) => [c.class_group_id, c])))
    .catch(() => new Map<number, ClassTemplates>());
  cache.set(key, { at: Date.now(), value });
  return value;
}

export function useClassTemplates(ids: number[], enabled: boolean): { map: Map<number, ClassTemplates>; loading: boolean } {
  const key = [...new Set(ids)].sort((a, b) => a - b).join(",");
  const [state, setState] = useState<{ key: string; map: Map<number, ClassTemplates> } | null>(null);
  useEffect(() => {
    if (!enabled || !key) return;
    let live = true;
    void loadClassTemplates(key.split(",").map(Number)).then((map) => live && setState({ key, map }));
    return () => {
      live = false;
    };
  }, [key, enabled]);
  const ready = state?.key === key;
  return { map: ready ? state!.map : new Map(), loading: enabled && !!key && !ready };
}
