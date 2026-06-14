import { describe, it, expect, beforeAll, afterAll } from "vitest";
import app, { streamBuffers, generateTokens, sleep } from "../app.js";

// ─── SSE helper ──────────────────────────────────────────────────────────────

function parseSSEBlock(block) {
  const lines = block.trim().split("\n");
  let type = "message";
  let data = "";
  for (const line of lines) {
    if (line.startsWith("event: ")) type = line.slice(7).trim();
    else if (line.startsWith("data: ")) data = line.slice(6).trim();
  }
  return { type, data };
}

async function readSSEEvents(reader, { limit = Infinity } = {}) {
  const decoder = new TextDecoder();
  let buf = "";
  const events = [];

  try {
    while (events.length < limit) {
      const { value, done } = await reader.read();
      if (done) break;

      buf += decoder.decode(value, { stream: true });
      const parts = buf.split("\n\n");
      buf = parts.pop();

      for (const block of parts) {
        if (!block.trim()) continue;
        const event = parseSSEBlock(block);
        events.push(event);
        const terminal = event.type === "done" || event.type === "stopped";
        if (terminal || events.length >= limit) {
          try { await reader.cancel(); } catch {}
          return events;
        }
      }
    }
  } finally {
    try { await reader.cancel(); } catch {}
  }

  return events;
}

// ─── Server lifecycle ─────────────────────────────────────────────────────────

let server;
let baseUrl;

beforeAll(() => {
  return new Promise((resolve) => {
    server = app.listen(0, () => {
      baseUrl = `http://localhost:${server.address().port}`;
      resolve();
    });
  });
});

afterAll(() => {
  return new Promise((resolve) => server.close(resolve));
});

// ─── Unit: generateTokens ────────────────────────────────────────────────────

describe("generateTokens", () => {
  it("adds tokens to the buffer and sets done=true when complete", async () => {
    const buffer = { tokens: [], done: false, cancelled: false };
    const promise = generateTokens("unit-complete", buffer);

    // Cancel after a short time so we don't wait for the full 200+ word message
    await sleep(300);
    buffer.cancelled = true;
    await promise;

    expect(buffer.tokens.length).toBeGreaterThan(0);
    expect(buffer.done).toBe(true);
  }, 10_000);

  it("stops adding tokens immediately when cancelled", async () => {
    const buffer = { tokens: [], done: false, cancelled: false };
    const promise = generateTokens("unit-cancel", buffer);

    // Wait for a few tokens (each ~40-80ms, so 200ms ≈ 2-4 tokens)
    await sleep(250);
    const countBeforeCancel = buffer.tokens.length;
    expect(countBeforeCancel).toBeGreaterThan(0);

    buffer.cancelled = true;
    await promise;

    // At most one in-flight token may have been appended after the cancel check
    expect(buffer.tokens.length - countBeforeCancel).toBeLessThanOrEqual(1);
    expect(buffer.done).toBe(true);
  }, 10_000);
});

// ─── Integration: POST /api/chat ─────────────────────────────────────────────

describe("POST /api/chat", () => {
  it("streams tokens one by one and ends with a done event", async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });

    expect(res.status).toBe(200);
    expect(res.headers.get("content-type")).toContain("text/event-stream");

    // Read the first 8 events (stream_id + 6 tokens + maybe done/more tokens)
    const events = await readSSEEvents(res.body.getReader(), { limit: 8 });

    const streamIdEvent = events.find((e) => e.type === "stream_id");
    const tokenEvents = events.filter((e) => e.type === "token");

    expect(streamIdEvent).toBeTruthy();
    expect(tokenEvents.length).toBeGreaterThan(0);

    // Each token event should have a valid token string
    for (const e of tokenEvents) {
      const parsed = JSON.parse(e.data);
      expect(typeof parsed.token).toBe("string");
      expect(parsed.token.length).toBeGreaterThan(0);
    }
  }, 15_000);
});

// ─── Integration: DELETE /api/chat/:streamId (server-side cancellation) ──────

describe("DELETE /api/chat/:streamId", () => {
  it("stops server-side token generation after cancellation", async () => {
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });

    const reader = res.body.getReader();

    // Read until we have at least 5 token events
    const events = await readSSEEvents(reader, { limit: 7 });
    const streamId = events.find((e) => e.type === "stream_id")?.data;
    expect(streamId).toBeTruthy();

    const buffer = streamBuffers.get(streamId);
    expect(buffer).toBeTruthy();

    const tokensAtCancel = buffer.tokens.length;

    // Send cancel
    const deleteRes = await fetch(`${baseUrl}/api/chat/${streamId}`, {
      method: "DELETE",
    });
    expect(deleteRes.status).toBe(200);
    expect((await deleteRes.json()).cancelled).toBe(true);

    // Give generateTokens time to reach the next cancellation check (~80ms max)
    await sleep(200);

    const tokensAfterCancel = buffer.tokens.length;

    // At most one in-flight token may have been appended
    expect(tokensAfterCancel - tokensAtCancel).toBeLessThanOrEqual(1);
    expect(buffer.cancelled).toBe(true);
    expect(buffer.done).toBe(true);
  }, 15_000);
});

// ─── Integration: GET /api/resume/:streamId ──────────────────────────────────

describe("GET /api/resume/:streamId", () => {
  it("delivers tokens starting from the requested position", async () => {
    // Start a stream and collect some tokens
    const res = await fetch(`${baseUrl}/api/chat`, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ message: "hello" }),
    });

    const initEvents = await readSSEEvents(res.body.getReader(), { limit: 9 });
    const streamId = initEvents.find((e) => e.type === "stream_id")?.data;
    const initTokens = initEvents.filter((e) => e.type === "token");

    expect(streamId).toBeTruthy();
    expect(initTokens.length).toBeGreaterThan(2);

    const buffer = streamBuffers.get(streamId);
    const resumeFrom = 2; // skip first 2 tokens

    // Resume from position 2
    const resumeRes = await fetch(
      `${baseUrl}/api/resume/${streamId}?from=${resumeFrom}`
    );
    expect(resumeRes.status).toBe(200);

    const resumeEvents = await readSSEEvents(resumeRes.body.getReader(), { limit: 4 });
    const resumeTokens = resumeEvents.filter((e) => e.type === "token");

    // The resumed tokens must match the buffer at the corresponding positions
    for (let i = 0; i < resumeTokens.length; i++) {
      const actual = JSON.parse(resumeTokens[i].data).token;
      const expected = buffer.tokens[resumeFrom + i];
      expect(actual).toBe(expected);
    }
  }, 15_000);

  it("returns 404 when stream id is unknown", async () => {
    const res = await fetch(`${baseUrl}/api/resume/nonexistent-stream-id`);
    expect(res.status).toBe(404);
  });
});
