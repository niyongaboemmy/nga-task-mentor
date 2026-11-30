/**
 * "Choose a starting card": the sections (school's cards, shared library,
 * ready-made, blank), selection and the `from` sent on Create, the search
 * box, the example upload after Create, library managers' rename / remove,
 * the Publish to library dialog, and the AI suggestions applied as one undo.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(() => "t1"), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const mapi = vi.hoisted(() => ({ presets: vi.fn(), create: vi.fn(), get: vi.fn(), flags: vi.fn() }));
const sapi = vi.hoisted(() => ({
  library: vi.fn(),
  publishToLibrary: vi.fn(),
  updateLibrary: vi.fn(),
  removeLibrary: vi.fn(),
  uploadReference: vi.fn(),
  removeReference: vi.fn(),
  reference: vi.fn(),
  suggest: vi.fn(),
}));
vi.mock("../../features/reportCardStudio/manager/api", async (orig) => ({
  ...(await orig<typeof import("../../features/reportCardStudio/manager/api")>()),
  managerApi: mapi,
  startApi: sapi,
}));
// The real thumbnail renders a whole card; the tests only need to know which definition it got.
vi.mock("../../features/reportCardStudio/manager/TemplateThumb", () => ({
  default: ({ def, id }: { def: { key?: string } | null; id: number }) => <div data-testid="thumb" data-key={def?.key ?? `id:${id}`} />,
}));

import { blankDefinition, presetDefinition, validate, hasBlockers } from "../../vendor/report-card-engine";
import NewCardDialog, { SEARCH_FROM } from "../../features/reportCardStudio/manager/NewCardDialog";
import LibraryItemDialog from "../../features/reportCardStudio/manager/LibraryItemDialog";
import { libraryFormProblems } from "../../features/reportCardStudio/manager/libraryForm";
import { MANAGER_STRINGS as M } from "../../features/reportCardStudio/manager/strings";
import type { LibraryItem, ManagerTemplate, WireDetail } from "../../features/reportCardStudio/manager/types";
import { studioSession } from "../../features/reportCardStudio/canvas/session";
import { mergePatch } from "../../features/reportCardStudio/reference/mergePatch";
import { applySuggestion } from "../../features/reportCardStudio/reference/applySuggestion";
import { checkReferenceFile, REFERENCE_MAX_BYTES } from "../../features/reportCardStudio/reference/referenceFile";
import SuggestDialog from "../../features/reportCardStudio/reference/SuggestDialog";
import { suggestErrorMessage } from "../../features/reportCardStudio/reference/suggestErrors";
import { REFERENCE_STRINGS as R } from "../../features/reportCardStudio/reference/strings";
import { renderStudio } from "./harness";

const D = M.newDialog;

const tpl = (id: number, name: string, over: Partial<ManagerTemplate> = {}): ManagerTemplate => ({
  id,
  name,
  preset_of: "normal",
  status: "active",
  liveVersion: 2,
  liveVersionId: 20 + id,
  publishedAt: "2026-11-10T08:00:00Z",
  dirty: false,
  bindings: [],
  updatedAt: "2026-11-10T08:00:00Z",
  draftUpdatedAt: "2026-11-10T08:00:00Z",
  draftUpdatedByName: null,
  thumbnailDef: presetDefinition("normal"),
  thumbnail: null,
  ...over,
});

const libItem = (id: number, name: string, over: Partial<LibraryItem> = {}): LibraryItem => ({
  id,
  name,
  description: "Termly modules card",
  tags: ["TVET", "Termly"],
  preset_of: "tvet",
  orientation: "portrait",
  definition: presetDefinition("tvet"),
  source_school: "Hillside Academy",
  version: 3,
  updated_at: "2026-11-20T08:00:00Z",
  ...over,
});

const detail = (id: number, name: string): WireDetail => ({
  id,
  name,
  preset_of: null,
  status: "draft",
  draft: presetDefinition("normal"),
  etag: "e1",
  draft_updated_at: null,
  draft_updated_by: null,
  draft_updated_by_name: null,
  draft_dirty: false,
  live: null,
  bindings: [],
  brand: { theme: {}, etag: null },
  assets: {},
  reference: null,
  created_at: null,
  updated_at: null,
});

function renderDialog(templates: ManagerTemplate[] = [], props: Partial<Parameters<typeof NewCardDialog>[0]> = {}) {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  const view = render(<NewCardDialog templates={templates} onClose={onClose} onCreated={onCreated} {...props} />);
  return { ...view, onCreated, onClose };
}

const section = (name: string) => screen.getByRole("region", { name }) as HTMLElement;
const cardButton = (scope: HTMLElement, title: string) => within(scope).getByText(title).closest("button") as HTMLButtonElement;

beforeEach(() => {
  for (const f of [...Object.values(mapi), ...Object.values(sapi), ...Object.values(toasts)]) f.mockReset();
  toasts.loading.mockReturnValue("t1");
  mapi.presets.mockResolvedValue([]);
  sapi.library.mockResolvedValue({ items: [], can_manage: false });
  URL.createObjectURL = vi.fn(() => "blob:example");
  URL.revokeObjectURL = vi.fn();
  studioSession.forTemplate(null);
});
afterEach(() => vi.useRealTimers());

describe("engine blank card", () => {
  it("is a valid minimal card", () => {
    const def = blankDefinition();
    expect(hasBlockers(validate(def))).toBe(false);
    expect(def.structure.components.map((c) => c.code)).toEqual(["TOT"]);
  });
});

describe("Choose a starting card: sections and selection", () => {
  it("shows the school's cards (not archived), the library, the ready-made cards and a blank card", async () => {
    sapi.library.mockResolvedValue({ items: [libItem(5, "Rwanda TVET termly")], can_manage: false });
    renderDialog([tpl(1, "Hillside General"), tpl(2, "Old card", { status: "archived" })]);

    const school = section(D.sections.school);
    expect(within(school).getByText("Hillside General")).toBeInTheDocument();
    expect(within(school).queryByText("Old card")).toBeNull();
    expect(within(school).getByText(M.status.live(2))).toBeInTheDocument();

    const library = await screen.findByRole("region", { name: new RegExp(D.sections.library) });
    expect(await within(library).findByText("Rwanda TVET termly")).toBeInTheDocument();
    expect(within(library).getByText(D.fromSchool("Hillside Academy"))).toBeInTheDocument();
    expect(within(library).getByText("TVET")).toBeInTheDocument();

    const presets = section(D.sections.presets);
    expect(await within(presets).findByText("Cambridge")).toBeInTheDocument();
    expect(cardButton(presets, "Cambridge")).toHaveAttribute("aria-pressed", "true");

    const blank = section(D.sections.blank);
    expect(within(blank).getByTestId("thumb")).toHaveAttribute("data-key", "blank");
  });

  it("shows a skeleton while the library loads and hides the section when it is empty", async () => {
    let release!: (v: { items: LibraryItem[]; can_manage: boolean }) => void;
    sapi.library.mockReturnValue(new Promise((r) => (release = r)));
    renderDialog();
    expect(await screen.findByTestId("library-skeleton")).toBeInTheDocument();
    await act(async () => release({ items: [], can_manage: false }));
    await waitFor(() => expect(screen.queryByRole("region", { name: new RegExp(D.sections.library) })).toBeNull());
  });

  it("creates from a library card with its name suggested", async () => {
    sapi.library.mockResolvedValue({ items: [libItem(5, "Rwanda TVET termly")], can_manage: false });
    mapi.create.mockResolvedValue(detail(40, "Rwanda TVET termly"));
    const { onCreated } = renderDialog([tpl(1, "Hillside General")]);
    const library = await screen.findByRole("region", { name: new RegExp(D.sections.library) });
    fireEvent.click(cardButton(library, "Rwanda TVET termly"));
    expect(screen.getByLabelText(D.nameLabel, { exact: false })).toHaveValue("Rwanda TVET termly");
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(mapi.create).toHaveBeenCalledWith({ from: "library:5", name: "Rwanda TVET termly" }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(toasts.success).toHaveBeenCalledWith(M.toasts.created("Rwanda TVET termly"));
  });

  it("copies one of the school's cards as template:<id> and starts blank as blank", async () => {
    mapi.create.mockResolvedValue(detail(41, "x"));
    renderDialog([tpl(3, "Hillside General")]);
    fireEvent.click(cardButton(section(D.sections.school), "Hillside General"));
    expect(screen.getByLabelText(D.nameLabel, { exact: false })).toHaveValue("Copy of Hillside General");
    fireEvent.click(cardButton(section(D.sections.blank), D.blankTitle));
    fireEvent.change(screen.getByLabelText(D.nameLabel, { exact: false }), { target: { value: "Plain card" } });
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(mapi.create).toHaveBeenCalledWith({ from: "blank", name: "Plain card" }));
  });

  it("offers a search box only above six cards, and it filters them", () => {
    const many = Array.from({ length: SEARCH_FROM + 1 }, (_, i) => tpl(i + 1, i === 0 ? "Cambridge annual" : `General ${i}`));
    renderDialog(many);
    const search = screen.getByRole("searchbox", { name: D.search });
    fireEvent.change(search, { target: { value: "cambridge" } });
    const school = section(D.sections.school);
    expect(within(school).getByText("Cambridge annual")).toBeInTheDocument();
    expect(within(school).queryByText("General 1")).toBeNull();
    fireEvent.change(search, { target: { value: "zzz" } });
    expect(within(school).getByText(D.noMatch("zzz"))).toBeInTheDocument();
  });

  it("has no search box with six cards or fewer", () => {
    renderDialog(Array.from({ length: SEARCH_FROM }, (_, i) => tpl(i + 1, `General ${i}`)));
    expect(screen.queryByRole("searchbox")).toBeNull();
  });
});

describe("Choose a starting card: example of the current card", () => {
  const drop = (file: File) => {
    const input = screen.getByLabelText(D.example.choose) as HTMLInputElement;
    fireEvent.change(input, { target: { files: [file] } });
  };

  it("refuses other types and files over 10 MB", () => {
    renderDialog();
    drop(new File(["x"], "card.gif", { type: "image/gif" }));
    expect(toasts.error).toHaveBeenCalledWith(D.example.wrongType, expect.anything());
    const big = new File(["x"], "card.png", { type: "image/png" });
    Object.defineProperty(big, "size", { value: REFERENCE_MAX_BYTES + 1 });
    drop(big);
    expect(toasts.error).toHaveBeenCalledWith(D.example.tooBig, expect.anything());
    expect(screen.queryByText("card.png")).toBeNull();
  });

  it("uploads the example after Create and opens the card with it beside", async () => {
    mapi.create.mockResolvedValue(detail(50, "New report card"));
    sapi.uploadReference.mockResolvedValue({ asset_id: 9, url: "https://files.example/9", mime: "image/png", name: "card.png" });
    const { onCreated } = renderDialog();
    const file = new File(["png"], "card.png", { type: "image/png" });
    drop(file);
    expect(screen.getByText("card.png")).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sapi.uploadReference).toHaveBeenCalledWith(50, file);
    expect(toasts.done).toHaveBeenCalledWith("t1", D.example.uploaded);
    const s = studioSession.get();
    expect(s.templateId).toBe(50);
    expect(s.compare).toBe(true);
    expect(s.reference).toMatchObject({ name: "card.png", assetId: 9 });
  });

  it("still opens the card when the upload fails, with a toast", async () => {
    mapi.create.mockResolvedValue(detail(51, "New report card"));
    sapi.uploadReference.mockRejectedValue(new Error("boom"));
    const { onCreated } = renderDialog();
    drop(new File(["pdf"], "card.pdf", { type: "application/pdf" }));
    expect(screen.getByText(D.example.pdf)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(toasts.error).toHaveBeenCalledWith(D.example.uploadFailed, expect.anything());
    expect(studioSession.get().reference).toMatchObject({ name: "card.pdf", assetId: null });
  });
});

describe("Choose a starting card: library managers", () => {
  it("renames and removes library cards from the overflow menu", async () => {
    sapi.library.mockResolvedValue({ items: [libItem(5, "Rwanda TVET termly"), libItem(6, "Cambridge lower")], can_manage: true });
    sapi.updateLibrary.mockResolvedValue(libItem(5, "TVET termly (RTB)"));
    sapi.removeLibrary.mockResolvedValue(undefined);
    renderDialog();
    fireEvent.click(await screen.findByRole("button", { name: M.library.more("Rwanda TVET termly") }));
    fireEvent.click(screen.getByRole("menuitem", { name: M.library.edit }));
    const edit = await screen.findByRole("dialog", { name: M.library.editTitle("Rwanda TVET termly") });
    fireEvent.change(within(edit).getByLabelText(M.library.nameLabel), { target: { value: "TVET termly (RTB)" } });
    fireEvent.click(within(edit).getByRole("button", { name: M.library.save }));
    await waitFor(() => expect(sapi.updateLibrary).toHaveBeenCalledWith(5, expect.objectContaining({ name: "TVET termly (RTB)" })));
    expect(await screen.findByText("TVET termly (RTB)")).toBeInTheDocument();
    expect(toasts.success).toHaveBeenCalledWith(M.library.saved("TVET termly (RTB)"));

    fireEvent.click(screen.getByRole("button", { name: M.library.more("Cambridge lower") }));
    fireEvent.click(screen.getByRole("menuitem", { name: M.library.remove }));
    fireEvent.click(screen.getByRole("menuitem", { name: M.library.removeConfirm }));
    await waitFor(() => expect(sapi.removeLibrary).toHaveBeenCalledWith(6));
    await waitFor(() => expect(screen.queryByText("Cambridge lower")).toBeNull());
    expect(toasts.success).toHaveBeenCalledWith(M.library.removed("Cambridge lower"));
  });

  it("shows no menu to people who can't manage the library", async () => {
    sapi.library.mockResolvedValue({ items: [libItem(5, "Rwanda TVET termly")], can_manage: false });
    renderDialog();
    expect(await screen.findByText("Rwanda TVET termly")).toBeInTheDocument();
    expect(screen.queryByRole("button", { name: M.library.more("Rwanda TVET termly") })).toBeNull();
  });
});

describe("Publish to library dialog", () => {
  it("publishes the live version with name, description and tags", async () => {
    sapi.publishToLibrary.mockResolvedValue(libItem(9, "Hillside General"));
    const onDone = vi.fn();
    render(<LibraryItemDialog mode={{ kind: "publish", template: tpl(3, "Hillside General") }} onClose={vi.fn()} onDone={onDone} />);
    expect(screen.getByText(M.library.liveVersion(2))).toBeInTheDocument();
    fireEvent.change(screen.getByLabelText(M.library.descriptionLabel, { exact: false }), { target: { value: "Termly card with positions" } });
    const tagInput = screen.getByLabelText(M.library.tagsLabel);
    fireEvent.change(tagInput, { target: { value: "Termly" } });
    fireEvent.keyDown(tagInput, { key: "Enter" });
    fireEvent.change(tagInput, { target: { value: "Positions," } });
    expect(screen.getByRole("button", { name: M.library.removeTag("Positions") })).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: M.library.submit }));
    await waitFor(() =>
      expect(sapi.publishToLibrary).toHaveBeenCalledWith({ template_id: 3, name: "Hillside General", description: "Termly card with positions", tags: ["Termly", "Positions"] }),
    );
    expect(toasts.success).toHaveBeenCalledWith(M.library.published("Hillside General"));
    expect(onDone).toHaveBeenCalled();
  });

  it("can't publish a card without a live version", () => {
    render(<LibraryItemDialog mode={{ kind: "publish", template: tpl(4, "Draft card", { liveVersion: null }) }} onClose={vi.fn()} onDone={vi.fn()} />);
    expect(screen.getByRole("alert")).toHaveTextContent(M.library.notLive);
    expect(screen.getByRole("button", { name: M.library.submit })).toBeDisabled();
  });

  it("explains a NOT_PUBLISHED refusal and toasts the failure", async () => {
    const { StudioApiError } = await import("../../features/reportCardStudio/api/errors");
    sapi.publishToLibrary.mockRejectedValue(new StudioApiError("NOT_PUBLISHED", "No live version", 422));
    render(<LibraryItemDialog mode={{ kind: "publish", template: tpl(3, "Hillside General") }} onClose={vi.fn()} onDone={vi.fn()} />);
    fireEvent.click(screen.getByRole("button", { name: M.library.submit }));
    expect(await screen.findByText(M.library.notLive, { selector: "p" })).toBeInTheDocument();
    expect(toasts.error).toHaveBeenCalledWith(M.library.publishFailed("Hillside General"), expect.objectContaining({ detail: M.library.notLive }));
  });

  it("checks the same rules as the server", () => {
    expect(libraryFormProblems({ name: "ab", description: "", tags: [] }).name).toBe(D.nameRule);
    expect(libraryFormProblems({ name: "Good name", description: "x".repeat(301), tags: [] }).description).toBeTruthy();
    expect(libraryFormProblems({ name: "Good name", description: "", tags: ["a", "b", "c", "d", "e", "f", "g"] }).tags).toBeTruthy();
    expect(libraryFormProblems({ name: "Good name", description: "", tags: ["x".repeat(25)] }).tags).toBeTruthy();
    expect(libraryFormProblems({ name: "Good name", description: "ok", tags: ["Termly"] })).toEqual({ name: null, description: null, tags: null });
  });
});

describe("Reference example helpers", () => {
  it("checks type and size", () => {
    expect(checkReferenceFile({ name: "a.png", type: "image/png", size: 10 })).toBeNull();
    expect(checkReferenceFile({ name: "a.pdf", type: "", size: 10 })).toBeNull();
    expect(checkReferenceFile({ name: "a.gif", type: "image/gif", size: 10 })).toBe("type");
    expect(checkReferenceFile({ name: "a.jpg", type: "image/jpeg", size: REFERENCE_MAX_BYTES + 1 })).toBe("size");
  });

  it("merges JSON merge patches without touching the input", () => {
    const a = { x: 1, y: { z: 2, w: [1, 2] } };
    expect(mergePatch(a, { y: { z: null, w: [3] }, n: "v" })).toEqual({ x: 1, y: { w: [3] }, n: "v" });
    expect(a).toEqual({ x: 1, y: { z: 2, w: [1, 2] } });
  });

  it("applies the chosen suggestions and skips one that would break the card", () => {
    const current = presetDefinition("normal");
    const s = {
      preset: "normal" as const,
      orientation: "landscape" as const,
      changes: [
        { label: "Card name", patch: { name: "Hillside termly" } },
        { label: "Broken", patch: { structure: { components: [] } } },
      ],
    };
    const r = applySuggestion(current, s, { preset: false, orientation: true, changes: [0, 1] }, { preset: "p", orientation: "Landscape page" });
    expect(r.applied).toEqual(["Landscape page", "Card name"]);
    expect(r.skipped).toEqual(["Broken"]);
    expect(r.definition.layout.page.orientation).toBe("landscape");
    expect(r.definition.name).toBe("Hillside termly");
    expect(hasBlockers(validate(r.definition))).toBe(false);
  });

  it("names the AI errors", () => {
    expect(suggestErrorMessage("AI_UNAVAILABLE")).toBe(R.aiUnavailable);
    expect(suggestErrorMessage("AI_NEEDS_IMAGE")).toBe(R.aiNeedsImage);
    expect(suggestErrorMessage("NETWORK")).toBeNull();
  });
});

describe("AI suggestions dialog", () => {
  it("applies the ticked changes as one undoable edit", async () => {
    const suggestion = {
      preset: "cambridge" as const,
      orientation: "landscape" as const,
      changes: [{ label: "Card title ANNUAL REPORT", patch: { name: "Suggested name" } }],
      notes: "The example shows three terms.",
    };
    const onClose = vi.fn();
    const { store, actions } = renderStudio(<SuggestDialog suggestion={suggestion} onClose={onClose} />);
    // replacing the whole card is offered but not ticked
    const preset = screen.getByRole("checkbox", { name: new RegExp(R.presetItem("Cambridge")) });
    expect(preset).not.toBeChecked();
    expect(screen.getByRole("checkbox", { name: R.orientationItem("landscape") })).toBeChecked();
    expect(screen.getByText(suggestion.notes)).toBeInTheDocument();
    fireEvent.click(screen.getByRole("button", { name: R.apply(2) }));
    expect(actions.edit).toHaveBeenCalledTimes(1);
    expect(store.getState().studio.doc?.draft.layout.page.orientation).toBe("landscape");
    expect(toasts.success).toHaveBeenCalledWith(R.applied(2), expect.objectContaining({ undo: expect.any(Function) }));
    expect(onClose).toHaveBeenCalled();
    act(() => (toasts.success.mock.calls[0][1] as { undo: () => void }).undo());
    expect(store.getState().studio.doc?.draft.layout.page.orientation).not.toBe("landscape");
  });
});

describe("Publish to library card action", () => {
  it("shows only for library managers on cards with a live version", async () => {
    const { default: TemplateCard } = await import("../../features/reportCardStudio/manager/TemplateCard");
    const onPublish = vi.fn();
    const props = { index: 0, templates: [], dir: null, ctx: { reload: vi.fn(), canManage: true }, extra: [], onOpen: vi.fn(), onChanged: vi.fn(), restoreGuard: () => null };
    const { rerender } = render(<TemplateCard {...props} t={tpl(3, "Hillside General")} onPublishLibrary={onPublish} />);
    fireEvent.click(screen.getByRole("button", { name: M.library.publish }));
    expect(onPublish).toHaveBeenCalledWith(expect.objectContaining({ id: 3 }));
    rerender(<TemplateCard {...props} t={tpl(4, "Draft card", { liveVersion: null })} onPublishLibrary={onPublish} />);
    expect(screen.queryByRole("button", { name: M.library.publish })).toBeNull();
    rerender(<TemplateCard {...props} t={tpl(3, "Hillside General")} />);
    expect(screen.queryByRole("button", { name: M.library.publish })).toBeNull();
  });
});
