/**
 * A small reader for text/event-stream bodies read with fetch (not
 * EventSource, so the sign-in token stays in a header and the request can be
 * a POST). Yields { event, data } per message; `data` is the joined data
 * lines. Comments (":") and unknown fields are skipped.
 */
export interface StreamMessage {
  event: string;
  data: string;
}

/** Split complete messages out of a buffer; returns them and the unfinished rest. */
export function parseEventChunk(buffer: string): {
  messages: StreamMessage[];
  rest: string;
} {
  const messages: StreamMessage[] = [];
  const text = buffer.replace(/\r\n?/g, "\n");
  const blocks = text.split("\n\n");
  const rest = blocks.pop() ?? "";
  for (const block of blocks) {
    let event = "message";
    const data: string[] = [];
    for (const line of block.split("\n")) {
      if (!line || line.startsWith(":")) continue;
      const i = line.indexOf(":");
      const field = i < 0 ? line : line.slice(0, i);
      const value = i < 0 ? "" : line.slice(i + 1).replace(/^ /, "");
      if (field === "event") event = value || "message";
      else if (field === "data") data.push(value);
    }
    if (data.length || event !== "message") messages.push({ event, data: data.join("\n") });
  }
  return { messages, rest };
}

export async function* readEventStream(body: ReadableStream<Uint8Array>): AsyncGenerator<StreamMessage> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  try {
    for (;;) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const { messages, rest } = parseEventChunk(buffer);
      buffer = rest;
      for (const m of messages) yield m;
    }
    buffer += decoder.decode();
    const { messages } = parseEventChunk(`${buffer}\n\n`);
    for (const m of messages) yield m;
  } finally {
    reader.releaseLock?.();
  }
}
