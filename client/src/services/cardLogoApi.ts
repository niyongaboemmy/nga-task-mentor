/** The logo on the report cards (server: services/cardLogo.ts). Works with the Report Card Studio on or off. */
import axios, { API_BASE_URL } from "../utils/axiosConfig";
import type { LogoSize } from "../components/ReportCard/CardLogoSizePanel";

export interface CardLogo extends LogoSize {
  /** "card" = uploaded for the cards, "builtin" = the logo shipped with the app, "none" = the school's name is printed. */
  source: "card" | "builtin" | "none";
  url: string | null;
  etag: string | null;
  can_edit: boolean;
  school: { name: string | null; logo_url: string | null; has_documents_logo: boolean; can_edit: boolean };
}

/** "/api/..." -> absolute address on the API origin (signed image addresses come back relative). */
export function apiFileUrl(url: string): string {
  if (/^(https?:|data:|blob:)/i.test(url)) return url;
  return `${API_BASE_URL.replace(/\/api\/?$/, "")}${url.startsWith("/") ? "" : "/"}${url}`;
}

const tidy = (l: CardLogo): CardLogo => ({ ...l, url: l.url ? apiFileUrl(l.url) : null });
const fileName = (blob: Blob) => `logo.${blob.type === "image/jpeg" ? "jpg" : blob.type === "image/webp" ? "webp" : "png"}`;

export const CardLogoApi = {
  async get(): Promise<CardLogo> {
    return tidy((await axios.get<{ data: CardLogo }>("/report-cards/card-logo")).data.data);
  },
  /** The image (when it changed) and its size on the card. */
  async save(input: { file: Blob | null; size: LogoSize; etag: string | null }): Promise<CardLogo> {
    const form = new FormData();
    form.append("logo_height", String(input.size.logo_height));
    form.append("logo_max_width", String(input.size.logo_max_width));
    if (input.etag) form.append("etag", input.etag);
    if (input.file) form.append("file", input.file, fileName(input.file));
    return tidy((await axios.put<{ data: CardLogo }>("/report-cards/card-logo", form)).data.data);
  },
  /** The same picture as the school's Documents logo in the MIS. */
  async saveToSchool(file: Blob): Promise<CardLogo> {
    const form = new FormData();
    form.append("file", file, fileName(file));
    return tidy((await axios.put<{ data: CardLogo }>("/report-cards/card-logo/school", form)).data.data);
  },
};
