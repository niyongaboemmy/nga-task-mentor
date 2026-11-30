/** Reference example files: what can be uploaded (client check; the server sniffs the bytes again). */
export const REFERENCE_MAX_BYTES = 10 * 1024 * 1024;
export const REFERENCE_IMAGE_TYPES = ["image/png", "image/jpeg", "image/webp"] as const;
export const REFERENCE_ACCEPT = [...REFERENCE_IMAGE_TYPES, "application/pdf"].join(",");

export type ReferenceFileProblem = "type" | "size";

/** The file's type from its MIME type, falling back to the extension (some systems send none). */
export function referenceMime(file: Pick<File, "type" | "name">): string {
  if (file.type) return file.type === "image/jpg" ? "image/jpeg" : file.type;
  const ext = /\.([a-z0-9]+)$/i.exec(file.name)?.[1]?.toLowerCase();
  return ext === "pdf" ? "application/pdf" : ext === "png" ? "image/png" : ext === "jpg" || ext === "jpeg" ? "image/jpeg" : ext === "webp" ? "image/webp" : "";
}

export const isPdfFile = (file: Pick<File, "type" | "name">) => referenceMime(file) === "application/pdf";

/** Why the file can't be used, or null. */
export function checkReferenceFile(file: Pick<File, "type" | "name" | "size">): ReferenceFileProblem | null {
  const mime = referenceMime(file);
  if (mime !== "application/pdf" && !(REFERENCE_IMAGE_TYPES as readonly string[]).includes(mime)) return "type";
  if (file.size > REFERENCE_MAX_BYTES) return "size";
  return null;
}
