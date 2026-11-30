/** Rules of the shared library form, the same as the server's (name 3-120, description <= 300, <= 6 tags of <= 24). */
import { validName } from "./helpers";
import { MANAGER_STRINGS as M } from "./strings";

const L = M.library;
export const LIBRARY_DESCRIPTION_MAX = 300;
export const LIBRARY_TAGS_MAX = 6;
export const LIBRARY_TAG_LEN = 24;

/** Problems of the form, by field (null when fine). */
export function libraryFormProblems(v: { name: string; description: string; tags: string[] }) {
  return {
    name: validName(v.name.trim()) ? null : M.newDialog.nameRule,
    description: v.description.trim().length > LIBRARY_DESCRIPTION_MAX ? L.descriptionRule(LIBRARY_DESCRIPTION_MAX) : null,
    tags: v.tags.length > LIBRARY_TAGS_MAX ? L.tooManyTags(LIBRARY_TAGS_MAX) : v.tags.some((t) => t.length > LIBRARY_TAG_LEN) ? L.tagTooLong(LIBRARY_TAG_LEN) : null,
  };
}

