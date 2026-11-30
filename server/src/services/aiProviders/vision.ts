import type { AIProvider, GenerateVisionJSONParams } from "./types";
import { orderedProviders, isCoolingDown, markCoolingDown } from "./registry";
import { friendlyAIErrorMessage, isDeadProviderError, isQuotaError } from "./errors";
import { assertAiApp } from "../aiPolicy";

/**
 * Prompt + one image (Report Card Studio "Suggest from my example" and
 * "Build it from my example"). Only providers that implement
 * generateVisionJSON take part: Gemini (inlineData), OpenAI, OpenRouter (free
 * vision models only, same :free guard), GLM (glm-4v-flash / GLM_VISION_MODEL)
 * and Groq (Llama 4 Scout / GROQ_VISION_MODEL), the last three through
 * OpenAI-compatible image_url content. DeepSeek reads no images and is never
 * sent one. Same policy chokepoint and cooldowns as generateStructuredContent.
 * Images and keys are never logged.
 */

type VisionProvider = AIProvider & Required<Pick<AIProvider, "generateVisionJSON">>;

const DEAD_PROVIDER_COOLDOWN_MS = 60 * 60 * 1000;
/** Vision-capable providers not in AI_PROVIDER_ORDER are tried after it, in this order. */
export const VISION_FALLBACK_ORDER = ["gemini", "openai", "openrouter", "glm", "groq"];

/**
 * Configured providers that read images: `order` (a preferred order, e.g.
 * preferredOrder(provider)) or AI_PROVIDER_ORDER first, then the other
 * vision-capable providers in VISION_FALLBACK_ORDER.
 */
export function visionProviders(order?: string[]): VisionProvider[] {
  const ordered = orderedProviders(order);
  const all = [...ordered, ...orderedProviders(VISION_FALLBACK_ORDER).filter((p) => !ordered.includes(p))];
  return all.filter((p): p is VisionProvider => typeof p.generateVisionJSON === "function" && p.isConfigured());
}

export const visionAvailable = (): boolean => visionProviders().length > 0;

export const visionModelOf = (p: AIProvider): string => {
  try {
    return p.visionModel?.() ?? "";
  } catch {
    return "";
  }
};

export class VisionUnavailableError extends Error {
  readonly code = "AI_UNAVAILABLE";
  constructor(message = "No AI provider that reads images is set up.") {
    super(message);
    this.name = "VisionUnavailableError";
  }
}

export async function generateVisionJSON<T = any>(params: GenerateVisionJSONParams): Promise<{ data: T; providerUsed: string }> {
  await assertAiApp("tm");
  const providers = visionProviders();
  if (!providers.length) throw new VisionUnavailableError();
  let lastErr: any = null;
  let attempted = 0;
  for (const provider of providers) {
    if (isCoolingDown(provider.name)) continue;
    attempted++;
    try {
      console.log(`[AI] Using ${provider.name} for vision`);
      return { data: await provider.generateVisionJSON<T>(params), providerUsed: provider.name };
    } catch (err: any) {
      lastErr = err;
      console.error(`[AI] Vision provider ${provider.name} failed:`, err?.message);
      coolDown(provider.name, err);
    }
  }
  if (!attempted) throw new VisionUnavailableError("The AI that reads images is busy. Try again in a few minutes.");
  throw new Error(friendlyAIErrorMessage(lastErr));
}

function coolDown(name: string, err: unknown) {
  if (isDeadProviderError(err)) markCoolingDown(name, DEAD_PROVIDER_COOLDOWN_MS);
  else if (isQuotaError(err)) markCoolingDown(name);
}

// ─── fallback with time limits (Build from my example) ─────────────────────

export type VisionAttemptOutcome = "ok" | "error" | "timeout" | "invalid_json" | "cooling_down" | "out_of_time";

/** One provider's turn, as reported back to the person (no keys, no image). */
export interface VisionAttempt {
  provider: string;
  model: string;
  outcome: VisionAttemptOutcome;
  ms: number;
  /** Plain words on what went wrong (never a key or the image). */
  message?: string;
  /** A repair request was sent after a reply that was not valid JSON. */
  repaired?: boolean;
}

export interface VisionRunOptions<T> {
  /** Preferred provider order (falls through to the rest). */
  order?: string[];
  perProviderTimeoutMs?: number;
  totalBudgetMs?: number;
  /** The person cancelled: stop at once. */
  signal?: AbortSignal;
  /** Shape check of a parsed reply: the value to keep, or null when it is not usable (then one repair is asked). */
  accept: (data: unknown) => T | null;
  /** Text added to the prompt for the one repair request. */
  repairPrompt: (problem: string) => string;
  /** Before each request (first try or repair). */
  onAttempt?: (info: { provider: string; model: string; repair: boolean }) => void;
}

export class VisionAllFailedError extends Error {
  readonly code = "AI_UNAVAILABLE";
  constructor(
    message: string,
    readonly tried: VisionAttempt[],
  ) {
    super(message);
    this.name = "VisionAllFailedError";
  }
}

export class VisionCancelledError extends Error {
  readonly code = "CANCELLED";
  constructor() {
    super("The build was cancelled.");
    this.name = "VisionCancelledError";
  }
}

class AttemptTimeout extends Error {
  constructor() {
    super("timed out");
    this.name = "AttemptTimeout";
  }
}

const MIN_ATTEMPT_MS = 2_000;

/** One request with its own time limit, aborted when the time is up or the person cancels. */
async function timed<T>(fn: (signal: AbortSignal) => Promise<T>, ms: number, outer?: AbortSignal): Promise<T> {
  if (outer?.aborted) throw new VisionCancelledError();
  const ctl = new AbortController();
  let timer: ReturnType<typeof setTimeout> | null = null;
  let onOuter: (() => void) | null = null;
  try {
    return await Promise.race([
      fn(ctl.signal),
      new Promise<never>((_, reject) => {
        timer = setTimeout(() => {
          ctl.abort();
          reject(new AttemptTimeout());
        }, ms);
        onOuter = () => {
          ctl.abort();
          reject(new VisionCancelledError());
        };
        outer?.addEventListener("abort", onOuter, { once: true });
      }),
    ]);
  } finally {
    if (timer) clearTimeout(timer);
    if (onOuter) outer?.removeEventListener("abort", onOuter);
  }
}

const isParseProblem = (e: unknown) => e instanceof SyntaxError;

/**
 * Try every configured vision provider in order until one returns a usable
 * reply: per-provider time limit, a total budget, one repair request after a
 * reply that is not valid JSON (or fails `accept`), cooldowns respected.
 * Throws VisionUnavailableError (none configured), VisionAllFailedError (with
 * tried[]) or VisionCancelledError.
 */
export async function runVisionWithFallback<T>(params: GenerateVisionJSONParams, opts: VisionRunOptions<T>): Promise<{ data: T; provider: string; model: string; tried: VisionAttempt[] }> {
  await assertAiApp("tm");
  const providers = visionProviders(opts.order);
  if (!providers.length) throw new VisionUnavailableError();
  const perProvider = opts.perProviderTimeoutMs ?? 25_000;
  const budget = opts.totalBudgetMs ?? 60_000;
  const started = Date.now();
  const tried: VisionAttempt[] = [];
  let lastErr: unknown = null;

  for (const provider of providers) {
    if (opts.signal?.aborted) throw new VisionCancelledError();
    const model = visionModelOf(provider);
    if (isCoolingDown(provider.name)) {
      tried.push({ provider: provider.name, model, outcome: "cooling_down", ms: 0, message: "Busy or out of quota: skipped for a few minutes." });
      continue;
    }
    const t0 = Date.now();
    const remaining = () => budget - (Date.now() - started);
    if (remaining() < MIN_ATTEMPT_MS) {
      tried.push({ provider: provider.name, model, outcome: "out_of_time", ms: 0, message: "Not tried: the time for the build ran out." });
      continue;
    }
    let repaired = false;
    let prompt = params.prompt;
    for (;;) {
      opts.onAttempt?.({ provider: provider.name, model, repair: repaired });
      try {
        console.log(`[AI] Using ${provider.name} for vision${repaired ? " (repair)" : ""}`);
        const reply = await timed((signal) => provider.generateVisionJSON({ ...params, prompt, signal }), Math.min(perProvider, remaining()), opts.signal);
        const data = opts.accept(reply);
        if (data == null) throw new SyntaxError("The reply did not have the expected shape");
        tried.push({ provider: provider.name, model, outcome: "ok", ms: Date.now() - t0, ...(repaired ? { repaired } : {}) });
        return { data, provider: provider.name, model, tried };
      } catch (err: any) {
        if (err instanceof VisionCancelledError || opts.signal?.aborted) throw new VisionCancelledError();
        if (isParseProblem(err) && !repaired && remaining() >= MIN_ATTEMPT_MS) {
          repaired = true;
          prompt = `${params.prompt}\n\n${opts.repairPrompt(String(err?.message ?? "not valid JSON"))}`;
          continue;
        }
        lastErr = err;
        const outcome: VisionAttemptOutcome = err instanceof AttemptTimeout ? "timeout" : isParseProblem(err) ? "invalid_json" : "error";
        const message =
          outcome === "timeout"
            ? `No answer within ${Math.round(Math.min(perProvider, budget) / 1000)} s.`
            : outcome === "invalid_json"
              ? "The answer could not be read as a card description."
              : friendlyAIErrorMessage(err);
        console.error(`[AI] Vision provider ${provider.name} failed (${outcome}):`, outcome === "error" ? err?.message : outcome);
        if (outcome === "error") coolDown(provider.name, err);
        tried.push({ provider: provider.name, model, outcome, ms: Date.now() - t0, message, ...(repaired ? { repaired } : {}) });
        break;
      }
    }
  }
  const allSkipped = tried.every((t) => t.outcome === "cooling_down" || t.outcome === "out_of_time");
  throw new VisionAllFailedError(allSkipped ? "The AI that reads images is busy. Try again in a few minutes." : friendlyAIErrorMessage(lastErr), tried);
}
