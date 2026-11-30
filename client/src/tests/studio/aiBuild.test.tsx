/**
 * "Build it from my example with AI": the option in the New card dialog
 * (only with a file and ai_build_available), the progress stepper and
 * Cancel, success opening the Studio with the "Built from your example"
 * panel, the failure path (toast, example kept, Retry build), the Studio's
 * rebuild with confirm and one Undo, and the stream reader.
 */
import { act, fireEvent, render, screen, waitFor, within } from "@testing-library/react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";

vi.mock("../../contexts/ThemeContext", () => ({ useTheme: () => ({ theme: "light" }) }));
const toasts = vi.hoisted(() => ({ success: vi.fn(), error: vi.fn(), sticky: vi.fn(), info: vi.fn(), dismiss: vi.fn(), undo: vi.fn(), loading: vi.fn(() => "t1"), done: vi.fn(), fail: vi.fn(), progress: vi.fn() }));
vi.mock("../../features/reportCardStudio/ui/notify", () => ({ notify: toasts, StudioToaster: () => null, STUDIO_TOASTS: "rc-studio" }));
const mapi = vi.hoisted(() => ({ presets: vi.fn(), create: vi.fn(), get: vi.fn(), flags: vi.fn(), saveDraft: vi.fn() }));
const sapi = vi.hoisted(() => ({
  library: vi.fn(),
  publishToLibrary: vi.fn(),
  updateLibrary: vi.fn(),
  removeLibrary: vi.fn(),
  uploadReference: vi.fn(),
  removeReference: vi.fn(),
  reference: vi.fn(),
  suggest: vi.fn(),
  build: vi.fn(),
}));
vi.mock("../../features/reportCardStudio/manager/api", async (orig) => ({
  ...(await orig<typeof import("../../features/reportCardStudio/manager/api")>()),
  managerApi: mapi,
  startApi: sapi,
}));
vi.mock("../../features/reportCardStudio/manager/TemplateThumb", () => ({
  default: ({ def, id }: { def: { key?: string } | null; id: number }) => <div data-testid="thumb" data-key={def?.key ?? `id:${id}`} />,
}));

import { presetDefinition } from "../../vendor/report-card-engine";
import NewCardDialog from "../../features/reportCardStudio/manager/NewCardDialog";
import { MANAGER_STRINGS as M } from "../../features/reportCardStudio/manager/strings";
import type { AiBuildEvent, AiBuildResult, WireDetail } from "../../features/reportCardStudio/manager/types";
import { studioSession } from "../../features/reportCardStudio/canvas/session";
import { resetStartFlags } from "../../features/reportCardStudio/reference/useStudioFlags";
import { advance, buildErrorText, resetAiBuild, triedOf, type BuildProgressState } from "../../features/reportCardStudio/reference/aiBuild";
import BuiltPanel, { checkTarget } from "../../features/reportCardStudio/reference/BuiltPanel";
import ReferenceSection from "../../features/reportCardStudio/reference/ReferenceSection";
import { REFERENCE_STRINGS as R } from "../../features/reportCardStudio/reference/strings";
import { parseEventChunk } from "../../features/reportCardStudio/api/eventStream";
import { StudioApiError } from "../../features/reportCardStudio/api/errors";
import { registerStep } from "../../features/reportCardStudio/shell/stepRegistry";
import { renderStudio } from "./harness";

const D = M.newDialog;
const B = R.build;

const detail = (id: number, name: string): WireDetail => ({
  id,
  name,
  preset_of: null,
  status: "draft",
  draft: presetDefinition("cambridge"),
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

const built = (over: Partial<AiBuildResult> = {}): AiBuildResult => {
  const definition = presetDefinition("tvet");
  definition.layout.page.orientation = "landscape";
  return {
    definition,
    built: ["Landscape page", "Columns per term: FA, CA, IA"],
    check: ["Weights were not printed: kept 15/10/25/50", "Signature roles look unusual"],
    provider: "gemini",
    model: "gemini-2.0-flash",
    ms: 8400,
    draft_etag: "e2",
    ...over,
  };
};

function renderDialog() {
  const onCreated = vi.fn();
  const onClose = vi.fn();
  render(<NewCardDialog templates={[]} onClose={onClose} onCreated={onCreated} />);
  return { onCreated, onClose };
}

const drop = (file = new File(["png"], "card.png", { type: "image/png" })) => {
  fireEvent.change(screen.getByLabelText(D.example.choose), { target: { files: [file] } });
  return file;
};
const aiOption = () => screen.queryByRole("button", { name: new RegExp(B.option) });

beforeEach(() => {
  for (const f of [...Object.values(mapi), ...Object.values(sapi), ...Object.values(toasts)]) f.mockReset();
  toasts.loading.mockReturnValue("t1");
  mapi.presets.mockResolvedValue([]);
  mapi.flags.mockResolvedValue({ studio_enabled: true, engine_v2: "on", can_view: true, can_manage: true, ai_suggest_available: true, ai_build_available: true });
  sapi.library.mockResolvedValue({ items: [], can_manage: false });
  sapi.uploadReference.mockResolvedValue({ asset_id: 9, url: "https://files.example/9", mime: "image/png", name: "card.png" });
  URL.createObjectURL = vi.fn(() => "blob:example");
  URL.revokeObjectURL = vi.fn();
  resetStartFlags();
  resetAiBuild();
  studioSession.forTemplate(null);
});
afterEach(() => vi.useRealTimers());

describe("New card dialog: build from my example with AI", () => {
  it("offers the AI option only with an example and ai_build_available, selected by default", async () => {
    renderDialog();
    await waitFor(() => expect(mapi.flags).toHaveBeenCalled());
    expect(aiOption()).toBeNull();
    drop();
    const option = await screen.findByRole("button", { name: new RegExp(B.option) });
    expect(option).toHaveAttribute("aria-pressed", "true");
    expect(screen.getByText(new RegExp(D.startingFrom(B.startingLabel).replace(/[()]/g, "\\$&")))).toBeInTheDocument();
    fireEvent.click(option);
    expect(option).toHaveAttribute("aria-pressed", "false");
    expect(toasts.info).toHaveBeenCalledWith(B.optionOff);
  });

  it("hides the option when the server says AI building isn't available", async () => {
    mapi.flags.mockResolvedValue({ studio_enabled: true, engine_v2: "on", can_view: true, can_manage: true, ai_build_available: false });
    renderDialog();
    await waitFor(() => expect(mapi.flags).toHaveBeenCalled());
    drop();
    await act(async () => undefined);
    expect(aiOption()).toBeNull();
  });

  it("shows the stages while building, then opens the Studio with the panel", async () => {
    mapi.create.mockResolvedValue(detail(60, "New report card"));
    let finish!: (r: AiBuildResult) => void;
    let emit!: (e: AiBuildEvent) => void;
    sapi.build.mockImplementation((_id: number, opts: { onEvent?: (e: AiBuildEvent) => void }) => {
      emit = (e) => opts.onEvent?.(e);
      return new Promise((r) => (finish = r));
    });
    const { onCreated } = renderDialog();
    drop();
    await screen.findByRole("button", { name: new RegExp(B.option) });
    fireEvent.click(screen.getByRole("button", { name: D.create }));

    const progress = await screen.findByTestId("ai-build-progress");
    expect(within(progress).getByText(B.stages.reading)).toBeInTheDocument();
    await act(async () => emit({ stage: "provider", provider: "gemini" }));
    expect(within(progress).getByText(B.stages.provider("Gemini"))).toBeInTheDocument();
    await act(async () => emit({ stage: "provider", provider: "openai" }));
    expect(within(progress).getByText(B.stages.provider("OpenAI"))).toBeInTheDocument();
    expect(within(progress).getByText(B.notAnswered("Gemini"))).toBeInTheDocument();
    await act(async () => emit({ stage: "building" }));
    expect(within(progress).getByText(B.stages.building).closest("li")).toHaveAttribute("aria-current", "step");
    expect(screen.getByRole("button", { name: B.cancel })).toBeInTheDocument();

    await act(async () => finish(built()));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sapi.uploadReference).toHaveBeenCalledWith(60, expect.any(File));
    expect(sapi.build).toHaveBeenCalledWith(60, expect.objectContaining({ signal: expect.any(Object) }));
    const opened = onCreated.mock.calls[0][0] as WireDetail;
    expect(opened.draft?.layout.page.orientation).toBe("landscape");
    expect(opened.etag).toBe("e2");
    await waitFor(() => expect(toasts.success).toHaveBeenCalledWith(B.created("Gemini")));
    const s = studioSession.get();
    expect(s.templateId).toBe(60);
    expect(s.compare).toBe(true);
    expect(s.aiBuild?.built).toContain("Landscape page");
  });

  it("does not build when the option is turned off", async () => {
    mapi.create.mockResolvedValue(detail(61, "New report card"));
    const { onCreated } = renderDialog();
    drop();
    fireEvent.click(await screen.findByRole("button", { name: new RegExp(B.option) }));
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    expect(sapi.build).not.toHaveBeenCalled();
  });

  it("on AI failure toasts the reason and still opens the card with the example", async () => {
    mapi.create.mockResolvedValue(detail(62, "New report card"));
    sapi.build.mockRejectedValue(new StudioApiError("AI_UNAVAILABLE", "No provider could read the card", 422, { tried: ["gemini", { provider: "openai" }] }));
    const { onCreated } = renderDialog();
    drop();
    await screen.findByRole("button", { name: new RegExp(B.option) });
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(B.failed, expect.objectContaining({ detail: expect.stringContaining(B.tried("Gemini, OpenAI")) })));
    const s = studioSession.get();
    expect(s.reference).toMatchObject({ name: "card.png", assetId: 9 });
    expect(s.compare).toBe(true);
    expect(s.aiBuildFailed).toContain(B.failed);
    expect((onCreated.mock.calls[0][0] as WireDetail).draft?.key).toBe("cambridge");
  });

  it("Cancel stops waiting and opens the card from the picked start", async () => {
    mapi.create.mockResolvedValue(detail(63, "New report card"));
    sapi.build.mockImplementation(
      (_id: number, opts: { signal: AbortSignal }) => new Promise((_r, reject) => opts.signal.addEventListener("abort", () => reject(new StudioApiError("ABORTED", "Stopped.")))),
    );
    const { onCreated } = renderDialog();
    drop();
    await screen.findByRole("button", { name: new RegExp(B.option) });
    fireEvent.click(screen.getByRole("button", { name: D.create }));
    await screen.findByTestId("ai-build-progress");
    fireEvent.click(screen.getByRole("button", { name: B.cancel }));
    await waitFor(() => expect(onCreated).toHaveBeenCalled());
    await waitFor(() => expect(toasts.info).toHaveBeenCalledWith(B.stopped));
    expect(studioSession.get().aiBuildFailed).toBe(B.stoppedShort);
  });
});

describe("Built from your example panel", () => {
  beforeEach(() => {
    registerStep({ id: "start", order: 10, label: "Start", title: "Start", text: "", Body: () => null });
    registerStep({ id: "marks", order: 20, label: "Marks", title: "Marks", text: "", Body: () => null });
    registerStep({ id: "design", order: 30, label: "Design", title: "Design", text: "", Body: () => null });
  });

  it("lists what was set and what to check, with links to the step", () => {
    studioSession.forTemplate(7);
    const r = built();
    studioSession.setAiBuild(7, { built: r.built, check: r.check, provider: "Gemini", model: r.model, ms: r.ms });
    const { actions } = renderStudio(<BuiltPanel />);
    expect(screen.getByText(B.panelTitle)).toBeInTheDocument();
    expect(screen.getByText(B.panelBy("Gemini", r.model, 8))).toBeInTheDocument();
    expect(screen.getByText("Landscape page")).toBeInTheDocument();
    expect(screen.getByText(r.check[0])).toBeInTheDocument();
    fireEvent.click(screen.getAllByRole("button", { name: B.goMarks })[0]);
    expect(actions.goStep).toHaveBeenCalledWith(2);
    fireEvent.click(screen.getByRole("button", { name: B.goDesign }));
    expect(actions.goStep).toHaveBeenCalledWith(3);
    fireEvent.click(screen.getByRole("button", { name: B.dismiss }));
    expect(screen.queryByText(B.panelTitle)).toBeNull();
  });

  it("after a failure shows the reason and Retry build", () => {
    studioSession.forTemplate(7);
    studioSession.setReference(new Blob(["x"], { type: "image/png" }), "card.png", 9);
    studioSession.setAiBuildFailed(7, B.unavailable);
    renderStudio(<BuiltPanel />);
    expect(screen.getByText(B.failedTitle)).toBeInTheDocument();
    expect(screen.getByText(B.unavailable)).toBeInTheDocument();
    expect(screen.getByRole("button", { name: B.retry })).toBeEnabled();
  });

  it("maps check items to steps", () => {
    expect(checkTarget("Weights were not printed: kept 15/10/25/50")).toBe("marks");
    expect(checkTarget("Main colour guessed as #1D4ED8")).toBe("design");
    expect(checkTarget("Something else")).toBeNull();
  });
});

describe("Studio Start step: build from my example", () => {
  it("replaces the draft after a confirm, and one Undo puts the previous draft back", async () => {
    studioSession.forTemplate(7);
    studioSession.setReference(new Blob(["x"], { type: "image/png" }), "card.png", 9);
    sapi.build.mockResolvedValue(built());
    mapi.saveDraft.mockResolvedValue({ etag: "e3" });
    const { store, actions } = renderStudio(<ReferenceSection />);
    const before = store.getState().studio.doc!.draft;

    fireEvent.click(await screen.findByRole("button", { name: B.button }));
    expect(screen.getByText(B.confirmTitle)).toBeInTheDocument();
    expect(sapi.build).not.toHaveBeenCalled();
    fireEvent.click(screen.getByRole("button", { name: B.confirm }));

    await waitFor(() => expect(store.getState().studio.doc?.draft.layout.page.orientation).toBe("landscape"));
    expect(actions.flush).toHaveBeenCalled();
    expect(store.getState().studio.draftEtag).toBe("e2");
    expect(studioSession.get().aiBuild?.provider).toBe("Gemini");
    const call = toasts.success.mock.calls.find((c) => c[0] === B.rebuilt("Gemini"));
    expect(call).toBeTruthy();

    await act(async () => (call![1] as { undo: () => void }).undo());
    await waitFor(() => expect(mapi.saveDraft).toHaveBeenCalledWith(7, before, "e2"));
    await waitFor(() => expect(store.getState().studio.doc?.draft).toEqual(before));
    expect(store.getState().studio.draftEtag).toBe("e3");
    expect(toasts.info).toHaveBeenCalledWith(B.undone);
    expect(studioSession.get().aiBuild).toBeNull();
  });

  it("keeps Suggest settings as the lighter option", async () => {
    studioSession.forTemplate(7);
    studioSession.setReference(new Blob(["x"], { type: "image/png" }), "card.png", 9);
    renderStudio(<ReferenceSection />);
    expect(await screen.findByRole("button", { name: B.button })).toBeInTheDocument();
    expect(screen.getByRole("button", { name: R.suggestLighter })).toHaveClass("ghost");
  });

  it("a failed rebuild keeps the draft and toasts with Retry", async () => {
    studioSession.forTemplate(7);
    studioSession.setReference(new Blob(["x"], { type: "image/png" }), "card.png", 9);
    sapi.build.mockRejectedValue(new StudioApiError("AI_UNAVAILABLE", "AI_UNAVAILABLE", 422, { tried: [] }));
    const { store } = renderStudio(<ReferenceSection />);
    const before = store.getState().studio.doc!.draft;
    fireEvent.click(await screen.findByRole("button", { name: B.button }));
    fireEvent.click(screen.getByRole("button", { name: B.confirm }));
    await waitFor(() => expect(toasts.error).toHaveBeenCalledWith(B.unavailable, expect.objectContaining({ actionLabel: B.retry })));
    expect(store.getState().studio.doc?.draft).toEqual(before);
    expect(studioSession.get().aiBuildFailed).toBe(B.unavailable);
  });
});

describe("AI build helpers", () => {
  it("parses event-stream chunks across borders", () => {
    const a = parseEventChunk('event: progress\ndata: {"stage":"reading"}\n\nevent: result\ndata: {"a"');
    expect(a.messages).toEqual([{ event: "progress", data: '{"stage":"reading"}' }]);
    const b = parseEventChunk(`${a.rest}:1}\n\n`);
    expect(b.messages).toEqual([{ event: "result", data: '{"a":1}' }]);
    expect(b.rest).toBe("");
  });

  it("tracks providers that didn't answer", () => {
    const p: BuildProgressState = { templateId: 1, stage: "reading", provider: null, tried: [], message: null, startedAt: 0 };
    const a = advance(p, { stage: "provider", provider: "gemini" });
    const b = advance(a, { stage: "provider", provider: "openrouter" });
    expect(b.tried).toEqual(["gemini"]);
    expect(advance(b, { stage: "building" }).provider).toBe("openrouter");
  });

  it("names tried providers and the unavailable case", () => {
    expect(triedOf({ tried: ["glm", { provider: "groq" }] })).toEqual(["GLM", "Groq"]);
    expect(buildErrorText(new StudioApiError("AI_UNAVAILABLE", "x", 422)).message).toBe(B.unavailable);
    expect(buildErrorText(new StudioApiError("AI_NEEDS_IMAGE", "x", 422)).message).toBe(R.aiNeedsImage);
  });
});

describe("startApi.build stream reader", () => {
  it("reads progress events and the result from text/event-stream, with a plain JSON fallback", async () => {
    const real = await vi.importActual<typeof import("../../features/reportCardStudio/manager/api")>("../../features/reportCardStudio/manager/api");
    const def = built().definition;
    const sse =
      `event: progress\ndata: ${JSON.stringify({ stage: "reading", message: "Reading" })}\n\n` +
      `event: progress\ndata: ${JSON.stringify({ stage: "provider", provider: "gemini" })}\n\n` +
      `event: result\ndata: ${JSON.stringify({ definition: def, built: ["Landscape page"], check: [], provider: "gemini", model: "m", ms: 5, draft_etag: "e9" })}\n\n`;
    const enc = new TextEncoder().encode(sse);
    const fetchMock = vi.fn(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Type": "text/event-stream" }),
      body: new ReadableStream<Uint8Array>({
        start(c) {
          c.enqueue(enc.slice(0, 40));
          c.enqueue(enc.slice(40));
          c.close();
        },
      }),
      text: async () => "",
    }));
    vi.stubGlobal("fetch", fetchMock);
    const events: AiBuildEvent[] = [];
    const out = await real.startApi.build(5, { onEvent: (e) => events.push(e) });
    expect(out.draft_etag).toBe("e9");
    expect(out.built).toEqual(["Landscape page"]);
    expect(events.map((e) => e.stage)).toEqual(["reading", "provider", "done"]);
    const [, init] = fetchMock.mock.calls[0] as unknown as [string, RequestInit];
    expect((init.headers as Record<string, string>).Accept).toBe("text/event-stream");

    // A server that ignores Accept answers with plain JSON.
    fetchMock.mockImplementationOnce(async () => ({
      ok: true,
      status: 200,
      headers: new Headers({ "Content-Type": "application/json" }),
      body: null as unknown as ReadableStream<Uint8Array>,
      text: async () => JSON.stringify({ definition: def, built: [], check: ["Check the weights"], provider: "openai", model: "m", ms: 5, draft_etag: "e10" }),
    }));
    expect((await real.startApi.build(5)).check).toEqual(["Check the weights"]);

    // A refusal keeps its code and details.
    fetchMock.mockImplementationOnce(async () => ({
      ok: false,
      status: 422,
      statusText: "Unprocessable",
      headers: new Headers({ "Content-Type": "application/json" }),
      body: null as unknown as ReadableStream<Uint8Array>,
      text: async () => JSON.stringify({ code: "AI_UNAVAILABLE", message: "No provider", details: { tried: ["gemini"] } }),
    }));
    await expect(real.startApi.build(5)).rejects.toMatchObject({ code: "AI_UNAVAILABLE", status: 422 });
    vi.unstubAllGlobals();
  });
});
