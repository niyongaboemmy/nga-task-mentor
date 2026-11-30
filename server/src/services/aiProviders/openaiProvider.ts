import OpenAI from "openai";
import { AIProvider, GenerateJSONParams, GenerateVisionJSONParams } from "./types";
import { toStrictJsonSchema } from "./strictJsonSchema";
import { parseJsonObject } from "./jsonObject";

const visionModel = () => process.env.OPENAI_VISION_MODEL || process.env.OPENAI_MODEL || "gpt-4o";

// Ported from nga_central_mis/backend/src/services/aiProviders/openaiProvider.ts
const isConfigured = () =>
  !!process.env.OPENAI_API_KEY && process.env.OPENAI_API_KEY !== "your_openai_api_key_here";

let client: OpenAI | null = null;
function getClient(): OpenAI {
  if (!client) {
    client = new OpenAI({ apiKey: process.env.OPENAI_API_KEY, timeout: 60_000 });
  }
  return client;
}

export const openaiProvider: AIProvider = {
  name: "openai",
  isConfigured,
  supportsStrictSchema: true,

  async generateJSON<T = any>(params: GenerateJSONParams): Promise<T> {
    const model = process.env.OPENAI_MODEL || "gpt-4o";

    const completion = await getClient().chat.completions.create({
      model,
      messages: [{ role: "user", content: params.prompt }],
      ...(params.maxOutputTokens ? { max_completion_tokens: params.maxOutputTokens } : {}),
      response_format: {
        type: "json_schema",
        json_schema: {
          name: params.schemaName || "response",
          strict: true,
          schema: toStrictJsonSchema(params.schema),
        },
      } as any,
    } as any);

    const text = completion.choices[0]?.message?.content || "{}";
    return JSON.parse(text) as T;
  },

  visionModel,

  async generateVisionJSON<T = any>(params: GenerateVisionJSONParams): Promise<T> {
    const model = visionModel();
    const completion = await getClient().chat.completions.create({
      model,
      messages: [
        {
          role: "user",
          content: [
            { type: "text", text: params.prompt },
            { type: "image_url", image_url: { url: `data:${params.image.mime};base64,${params.image.data}` } },
          ],
        },
      ],
      ...(params.maxOutputTokens ? { max_completion_tokens: params.maxOutputTokens } : {}),
      response_format: {
        type: "json_schema",
        json_schema: { name: params.schemaName || "response", strict: true, schema: toStrictJsonSchema(params.schema) },
      } as any,
    } as any, params.signal ? { signal: params.signal } : undefined);
    return parseJsonObject(completion.choices[0]?.message?.content || "") as T;
  },

  async generateText(prompt: string, maxOutputTokens?: number): Promise<string> {
    const model = process.env.OPENAI_MODEL || "gpt-4o";
    const completion = await getClient().chat.completions.create({
      model,
      messages: [{ role: "user", content: prompt }],
      ...(maxOutputTokens ? { max_completion_tokens: maxOutputTokens } : {}),
    });
    return completion.choices[0]?.message?.content || "";
  },
};
