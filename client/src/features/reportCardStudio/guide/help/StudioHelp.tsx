/**
 * The help drawer (plan 10.3, key ?): search, articles grouped by step,
 * one article at a time with in-article links, and the tour / keyboard
 * entry points. Articles come from the bundled index (loaded lazily, with a
 * skeleton). "Learn more" on info icons opens the matching article heading.
 */
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { AnimatePresence, motion } from "framer-motion";
import { ArrowLeft, Keyboard, PlayCircle, RotateCcw, Search, X } from "lucide-react";
import type { StudioActions } from "../../shell/actionsContext";
import StudioPortal from "../../ui/StudioPortal";
import { Btn, IconButton } from "../../ui/controls";
import { useMotionSafe } from "../../ui/motion";
import { notify } from "../../ui/notify";
import { RowsSkeleton } from "../../ui/skeletons";
import { useDelayedFlag } from "../../hooks/useDelayedFlag";
import { guideStore, useGuideUi } from "../guideStore";
import { useOnboarding } from "../onboarding/useOnboarding";
import { TOUR_STOPS } from "../tour/stops";
import { GUIDE_STRINGS as G } from "../strings";
import { Markdown, type MarkdownLinks } from "./markdown";
import { GROUP_ORDER, loadLibrary, peekLibrary, resolveTarget, searchLibrary, type HelpLibrary } from "./library";
import type { HelpTarget } from "./types";

const ID_PREFIX = "rcg-h-";

function Highlight({ text, words }: { text: string; words: string[] }) {
  if (!words.length) return <>{text}</>;
  const re = new RegExp(`(${words.map((w) => w.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")).join("|")})`, "ig");
  return (
    <>
      {text.split(re).map((part, i) => (i % 2 ? <mark key={i}>{part}</mark> : part))}
    </>
  );
}

export default function StudioHelp({ actions }: { actions: StudioActions | null }) {
  const { open, target, nonce } = useGuideUi((s) => s.help);
  const m = useMotionSafe();
  const [lib, setLib] = useState<HelpLibrary | null>(peekLibrary());
  const [error, setError] = useState<string | null>(null);
  const [loadNonce, setLoadNonce] = useState(0);
  const [query, setQuery] = useState("");
  const [current, setCurrent] = useState<HelpTarget | null>(null);
  const panelRef = useRef<HTMLDivElement>(null);
  const scrollRef = useRef<HTMLDivElement>(null);
  const searchRef = useRef<HTMLInputElement>(null);
  const { state: onboarding } = useOnboarding();
  const loading = open && !lib && !error;
  const showSkeleton = useDelayedFlag(loading);

  // Load the article index the first time help opens.
  useEffect(() => {
    if (!open || lib) return;
    let live = true;
    setError(null);
    loadLibrary()
      .then((l) => live && setLib(l))
      .catch(() => {
        if (!live) return;
        setError(G.help.loadError);
        notify.error(G.help.loadError, { actionLabel: G.help.retry, onAction: () => setLoadNonce((n) => n + 1) });
      });
    return () => {
      live = false;
    };
  }, [open, lib, loadNonce]);

  // Each open request (nonce) picks the article, or the list.
  useEffect(() => {
    if (!open || !lib) return;
    if (target == null) {
      setCurrent(null);
      return;
    }
    const t = resolveTarget(lib, target);
    if (!t) notify.info(G.help.notFound);
    setCurrent(t);
    setQuery("");
  }, [open, lib, target, nonce]);

  // Return focus to where it was when the drawer closes.
  useEffect(() => {
    if (!open) return;
    const prev = document.activeElement as HTMLElement | null;
    return () => prev?.focus?.();
  }, [open]);

  // Scroll to the heading (or the top) and focus it.
  useEffect(() => {
    if (!open || !lib) return;
    const raf = requestAnimationFrame(() => {
      const scroller = scrollRef.current;
      if (!scroller) return;
      if (!current) {
        scroller.scrollTop = 0;
        searchRef.current?.focus();
        return;
      }
      const h = current.anchor ? scroller.querySelector<HTMLElement>(`#${ID_PREFIX}${current.anchor}`) : null;
      if (h) {
        h.scrollIntoView({ block: "start", behavior: m.reduce ? "auto" : "smooth" });
        h.classList.add("hl");
        h.focus({ preventScroll: true });
        window.setTimeout(() => h.classList.remove("hl"), 1600);
      } else {
        scroller.scrollTop = 0;
        scroller.querySelector<HTMLElement>(".rcg-art-title")?.focus({ preventScroll: true });
      }
    });
    return () => cancelAnimationFrame(raf);
  }, [open, lib, current, m.reduce]);

  const links = useMemo<MarkdownLinks>(
    () => ({
      onNavigate: (t) => setCurrent(t),
      titleOf: (id) => lib?.byId.get(id)?.title ?? null,
    }),
    [lib],
  );

  const words = useMemo(() => query.toLowerCase().trim().split(/\s+/).filter(Boolean), [query]);
  const hits = useMemo(() => (lib && words.length ? searchLibrary(lib, query) : []), [lib, words, query]);
  const article = current && lib ? lib.byId.get(current.id) : undefined;

  const close = useCallback(() => guideStore.closeHelp(), []);

  const onKeyDown = (e: React.KeyboardEvent) => {
    if (e.key === "Escape") {
      e.stopPropagation();
      e.nativeEvent.stopImmediatePropagation();
      if (article) setCurrent(null);
      else close();
      return;
    }
    if (e.key !== "Tab" || !panelRef.current) return;
    const f = Array.from(panelRef.current.querySelectorAll<HTMLElement>("a[href], button:not([disabled]), input:not([disabled]), [tabindex]:not([tabindex='-1'])"));
    if (!f.length) return;
    if (e.shiftKey && document.activeElement === f[0]) {
      e.preventDefault();
      f[f.length - 1].focus();
    } else if (!e.shiftKey && document.activeElement === f[f.length - 1]) {
      e.preventDefault();
      f[0].focus();
    }
  };

  const tourStop = onboarding.tour.stop;
  const canResume = (onboarding.tour.status === "ended" || onboarding.tour.status === "active") && tourStop > 0;
  const startTour = (at: number) => {
    guideStore.startTour(at);
  };

  return (
    <StudioPortal>
      <AnimatePresence>
        {open ? (
          <>
            <motion.div key="scrim" className="rcg-help-scrim" initial={{ opacity: 0 }} animate={{ opacity: 1 }} exit={{ opacity: 0 }} transition={m.t(0.15)} onClick={close} aria-hidden="true" />
            <motion.aside
              key="help"
              ref={panelRef}
              className="rcg-help"
              role="dialog"
              aria-modal="true"
              aria-label={G.help.label}
              onKeyDown={onKeyDown}
              initial={{ opacity: 0, x: m.px(40) }}
              animate={{ opacity: 1, x: 0 }}
              exit={{ opacity: 0, x: m.px(40) }}
              transition={m.t(0.2)}
            >
              <div className="rcg-help-head">
                <div className="row">
                  {article ? (
                    <IconButton label={G.help.back} onClick={() => setCurrent(null)}>
                      <ArrowLeft size={15} aria-hidden="true" />
                    </IconButton>
                  ) : null}
                  <h2>{G.help.title}</h2>
                  <IconButton label={G.help.close} onClick={close}>
                    <X size={15} aria-hidden="true" />
                  </IconButton>
                </div>
                {article ? null : (
                  <div className="rcg-search">
                    <Search size={14} aria-hidden="true" />
                    <input
                      ref={searchRef}
                      type="text"
                      value={query}
                      onChange={(e) => setQuery(e.target.value)}
                      placeholder={G.help.searchPlaceholder}
                      aria-label={G.help.search}
                      maxLength={80}
                      disabled={!lib}
                    />
                  </div>
                )}
              </div>
              <div className="rcs-scroll" ref={scrollRef} aria-busy={loading}>
                <div className="rcg-help-body">
                  {!lib ? (
                    error ? (
                      <div role="alert" className="grid gap-2">
                        <p className="rcg-status">{error}</p>
                        <Btn variant="pri" onClick={() => setLoadNonce((n) => n + 1)}>
                          {G.help.retry}
                        </Btn>
                      </div>
                    ) : showSkeleton ? (
                      <div aria-label={G.help.loading}>
                        <RowsSkeleton rows={6} />
                      </div>
                    ) : null
                  ) : article ? (
                    <article className="grid gap-3" aria-labelledby="rcg-art-title">
                      <header>
                        <h3 id="rcg-art-title" className="rcg-art-title" tabIndex={-1}>
                          {article.title}
                        </h3>
                        <p className="rcg-art-summary">{article.summary}</p>
                      </header>
                      <Markdown source={article.body} links={links} idPrefix={ID_PREFIX} />
                    </article>
                  ) : words.length ? (
                    <div className="rcg-group" aria-live="polite">
                      <p className="rcg-status">{hits.length ? G.help.results(hits.length) : G.help.noResults(query.trim())}</p>
                      {hits.map((h) => (
                        <button key={h.article.id} type="button" className="rcg-art" onClick={() => setCurrent({ id: h.article.id })}>
                          <b>
                            <Highlight text={h.article.title} words={words} />
                          </b>
                          <span>
                            <Highlight text={h.snippet} words={words} />
                          </span>
                        </button>
                      ))}
                    </div>
                  ) : (
                    GROUP_ORDER.map((g) => {
                      const list = lib.articles.filter((a) => a.group === g);
                      if (!list.length) return null;
                      return (
                        <section key={g} className="rcg-group" aria-label={G.help.groups[g] || g}>
                          <h3>{G.help.groups[g] || g}</h3>
                          {list.map((a) => (
                            <button key={a.id} type="button" className="rcg-art" onClick={() => setCurrent({ id: a.id })}>
                              <b>{a.title}</b>
                              <span>{a.summary}</span>
                            </button>
                          ))}
                        </section>
                      );
                    })
                  )}
                </div>
              </div>
              {actions ? (
                <div className="rcg-help-foot">
                  {canResume ? (
                    <>
                      <Btn variant="pri" size="sm" onClick={() => startTour(tourStop)}>
                        <PlayCircle size={14} aria-hidden="true" /> {G.help.tourResume(tourStop + 1, TOUR_STOPS.length)}
                      </Btn>
                      <Btn size="sm" onClick={() => startTour(0)}>
                        <RotateCcw size={14} aria-hidden="true" /> {G.help.tourRestart}
                      </Btn>
                    </>
                  ) : (
                    <Btn variant="pri" size="sm" onClick={() => startTour(0)}>
                      <PlayCircle size={14} aria-hidden="true" /> {G.help.tourAgain}
                    </Btn>
                  )}
                  <Btn
                    size="sm"
                    onClick={() => {
                      close();
                      actions.openKeyboardMap();
                    }}
                  >
                    <Keyboard size={14} aria-hidden="true" /> {G.help.keyboard}
                  </Btn>
                </div>
              ) : (
                <div />
              )}
            </motion.aside>
          </>
        ) : null}
      </AnimatePresence>
    </StudioPortal>
  );
}
