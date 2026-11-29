/**
 * POST /api/report-card-templates/:id/pdf with live progress.
 *
 * fetch (not axios) so the class pack can be read as it streams: pdfkit
 * writes each finished page object ("/Type /Page") as soon as the next page
 * starts, so counting them gives "12/32" while the server is still drawing.
 * Same headers as the app's axios instance (session token + MIS token).
 */
import { API_BASE_URL } from "../../../utils/axiosConfig";
import type { TemplateDefinition } from "../../../vendor/report-card-engine";
import { StudioApiError } from "../api/errors";

export interface PdfExportBody {
  scope: "card" | "class";
  class_group_id?: number | null;
  term?: number | string | null;
  view?: "termly" | "annual";
  student_id?: string | number | null;
  definition?: TemplateDefinition;
}

export interface PdfExportResult {
  blob: Blob;
  fileName: string;
  cards: number | null;
}

const PAGE_MARK = "/Type /Page";

function headers(): Record<string, string> {
  const h: Record<string, string> = { "Content-Type": "application/json", Accept: "application/pdf, application/json" };
  try {
    const token = localStorage.getItem("tm_auth_token");
    if (token) h.Authorization = `Bearer ${token}`;
    const mis = localStorage.getItem("misToken");
    if (mis) h["x-mis-token"] = mis;
  } catch {
    /* storage blocked: the cookie session still applies */
  }
  return h;
}

function fileNameOf(res: Response, fallback: string): string {
  const cd = res.headers.get("Content-Disposition") || "";
  const m = /filename="?([^";]+)"?/i.exec(cd);
  return m ? m[1] : fallback;
}

/** Count complete page objects in a chunk, carrying a short tail across chunk borders. */
function pageCounter() {
  const decoder = new TextDecoder("latin1");
  let tail = "";
  let pages = 0;
  return (chunk: Uint8Array): number => {
    const text = tail + decoder.decode(chunk, { stream: true });
    let i = text.indexOf(PAGE_MARK);
    while (i >= 0) {
      const next = text.charAt(i + PAGE_MARK.length);
      if (next && next !== "s") pages++;
      i = text.indexOf(PAGE_MARK, i + PAGE_MARK.length);
    }
    tail = text.slice(-PAGE_MARK.length);
    return pages;
  };
}

export async function exportTemplatePdf(
  templateId: number,
  body: PdfExportBody,
  onProgress?: (done: number, total: number | null) => void,
  signal?: AbortSignal,
): Promise<PdfExportResult> {
  let res: Response;
  try {
    res = await fetch(`${API_BASE_URL}/report-card-templates/${templateId}/pdf`, { method: "POST", headers: headers(), credentials: "include", body: JSON.stringify(body), signal });
  } catch (e) {
    throw new StudioApiError("NETWORK", e instanceof Error ? e.message : "Network error");
  }
  if (!res.ok) {
    let data: { code?: string; message?: string; details?: unknown } = {};
    try {
      data = await res.json();
    } catch {
      /* not JSON */
    }
    throw new StudioApiError(data.code || (res.status === 403 ? "FORBIDDEN" : "UNKNOWN"), data.message || res.statusText, res.status, data.details);
  }
  const totalHeader = Number(res.headers.get("X-Card-Count"));
  const total = Number.isFinite(totalHeader) && totalHeader > 0 ? totalHeader : null;
  const fallback = body.scope === "class" ? "report-cards-class.pdf" : "report-card.pdf";
  if (!res.body || body.scope === "card") {
    const blob = await res.blob();
    return { blob, fileName: fileNameOf(res, fallback), cards: body.scope === "card" ? 1 : total };
  }
  const reader = res.body.getReader();
  const count = pageCounter();
  const parts: BlobPart[] = [];
  let ended = false;
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break;
      if (!value) continue;
      parts.push(value.slice().buffer);
      const pages = count(value);
      // A page object is written when the next page starts: never claim the last card early.
      onProgress?.(total != null ? Math.min(pages, total - 1) : pages, total);
      if (new TextDecoder("latin1").decode(value.slice(-64)).includes("%%EOF")) ended = true;
    }
  } catch (e) {
    throw new StudioApiError("STREAM_CUT", e instanceof Error ? e.message : "The download stopped");
  }
  if (!ended) throw new StudioApiError("STREAM_CUT", "The PDF ended early");
  onProgress?.(total ?? 0, total);
  return { blob: new Blob(parts, { type: "application/pdf" }), fileName: fileNameOf(res, fallback), cards: total };
}

/** Save a blob through a temporary link (no window is opened). */
export function saveBlob(blob: Blob, fileName: string): void {
  const url = URL.createObjectURL(blob);
  const a = document.createElement("a");
  a.href = url;
  a.download = fileName;
  a.rel = "noopener";
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 30_000);
}
