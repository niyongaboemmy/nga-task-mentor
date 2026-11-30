import type { AIProvider, GenerateVisionJSONParams } from "./types";
import { orderedProviders, isCoolingDown, markCoolingDown } from "./registry";
import { friendlyAIErrorMessage, isDeadProviderError, isQuotaError } from "./errors";
import { assertAiApp } from "../aiPolicy";

/**
 * Prompt + one image (Report Card Studio "Suggest from my example"). Only the
 * providers that implement generateVisionJSON take part: Gemini and OpenAI.
 * The text-only providers (Groq, DeepSeek, GLM, OpenRouter free) are skipped,
 * never sent a request they can't read. Same policy chokepoint and cooldowns
 * as generateStructuredContent.
 */

type VisionProvider = AIProvider & Required<Pick<AIProvider, "generateVisionJSON">>;

const DEAD_PROVIDER_COOLDOWN_MS = 60 * 60 * 1000;

/** Configured providers that read images, in AI_PROVIDER_ORDER (gemini and openai also when not listed). */
export function visionProviders(): VisionProvider[] {
  const ordered = orderedProviders();
  const all = [...ordered, ...orderedProviders(["gemini", "openai"]).filter((p) => !ordered.includes(p))];
  return all.filter((p): p is VisionProvider => typeof p.generateVisionJSON === "function" && p.isConfigured());
}

export const visionAvailable = (): boolean => visionProviders().length > 0;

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
      if (isDeadProviderError(err)) markCoolingDown(provider.name, DEAD_PROVIDER_COOLDOWN_MS);
      else if (isQuotaError(err)) markCoolingDown(provider.name);
    }
  }
  if (!attempted) throw new VisionUnavailableError("The AI that reads images is busy. Try again in a few minutes.");
  throw new Error(friendlyAIErrorMessage(lastErr));
}
