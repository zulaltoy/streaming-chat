import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { renderHook, act, waitFor } from "@testing-library/react";
import { useChat } from "./useChat";

// ─── SSE mock helpers ─────────────────────────────────────────────────────────

function makeSseResponse(events, { status = 200 } = {}) {
  const encoder = new TextEncoder();
  const stream = new ReadableStream({
    start(controller) {
      for (const { type, data } of events) {
        const line = `event: ${type}\ndata: ${data}\n\n`;
        controller.enqueue(encoder.encode(line));
      }
      controller.close();
    },
  });
  return Promise.resolve(new Response(stream, { status }));
}

function tokenEvent(word) {
  return { type: "token", data: JSON.stringify({ token: word }) };
}

// ─── Setup ────────────────────────────────────────────────────────────────────

const mockFetch = vi.fn();

function makeLocalStorageMock() {
  let store = {};
  return {
    getItem: (key) => store[key] ?? null,
    setItem: (key, value) => { store[key] = String(value); },
    removeItem: (key) => { delete store[key]; },
    clear: () => { store = {}; },
  };
}

beforeEach(() => {
  vi.stubGlobal("localStorage", makeLocalStorageMock());
  vi.stubGlobal("fetch", mockFetch);
  mockFetch.mockReset();
});

afterEach(() => {
  vi.unstubAllGlobals();
});

// ─── Tests ────────────────────────────────────────────────────────────────────

describe("useChat — optimistic UI", () => {
  it("adds the user message to state before the server responds", async () => {
    // fetch never resolves during this test — we just check what happens synchronously
    mockFetch.mockReturnValue(new Promise(() => {}));

    const { result } = renderHook(() => useChat());

    act(() => {
      result.current.sendMessage("Where should I travel?");
    });

    // User message must be visible immediately
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "Where should I travel?",
    });
    // Placeholder assistant bubble must appear immediately
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      content: "",
      streaming: true,
    });
  });
});

describe("useChat — successful stream", () => {
  it("fills assistant message with streamed tokens and marks it complete", async () => {
    mockFetch.mockReturnValueOnce(
      makeSseResponse([
        { type: "stream_id", data: "test-stream-1" },
        tokenEvent("Hello "),
        tokenEvent("world! "),
        { type: "done", data: "{}" },
      ])
    );

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("hi");
    });

    const assistant = result.current.messages[1];
    expect(assistant.content).toBe("Hello world! ");
    expect(assistant.streaming).toBe(false);
    expect(assistant.error).toBeFalsy();
    expect(assistant.stopped).toBeFalsy();
  });
});

describe("useChat — server-side cancellation", () => {
  it("marks the assistant message as stopped when server sends a stopped event", async () => {
    mockFetch.mockReturnValueOnce(
      makeSseResponse([
        { type: "stream_id", data: "test-stream-2" },
        tokenEvent("Partial "),
        tokenEvent("reply "),
        { type: "stopped", data: "{}" },
      ])
    );

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("hi");
    });

    const assistant = result.current.messages[1];
    expect(assistant.content).toBe("Partial reply ");
    expect(assistant.stopped).toBe(true);
    expect(assistant.streaming).toBe(false);
  });
});

describe("useChat — error reconciliation", () => {
  it("marks message as error without ghost messages or duplicates after network failure", async () => {
    // Fail before any SSE events arrive (so streamId is null → no reconnect loop)
    mockFetch.mockRejectedValueOnce(new Error("Network error"));

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("test");
    });

    // Exactly 2 messages: 1 user + 1 assistant
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toMatchObject({
      role: "user",
      content: "test",
    });
    expect(result.current.messages[1]).toMatchObject({
      role: "assistant",
      error: true,
      streaming: false,
    });
    // No content should have leaked into the error message
    expect(result.current.messages[1].content).toBe("");
    expect(result.current.isStreaming).toBe(false);
  });

  it("recovers via reconnect when the connection drops mid-stream", async () => {
    // First fetch: stream_id + 2 tokens, then closes without 'done' → triggers reconnect
    mockFetch
      .mockReturnValueOnce(
        makeSseResponse([
          { type: "stream_id", data: "test-stream-3" },
          tokenEvent("Hello "),
          tokenEvent("there! "),
          // no done — simulates mid-stream drop
        ])
      )
      // Resume fetch: picks up from token 2 and finishes
      .mockReturnValueOnce(
        makeSseResponse([
          tokenEvent("How "),
          tokenEvent("are "),
          tokenEvent("you? "),
          { type: "done", data: "{}" },
        ])
      );

    const { result } = renderHook(() => useChat());

    // The reconnect sleep is 1s — use fake timers to skip it
    vi.useFakeTimers();

    let promise;
    act(() => {
      promise = result.current.sendMessage("hi");
    });

    // Advance past the reconnect sleep delay (1s for first retry)
    await act(async () => {
      await vi.advanceTimersByTimeAsync(1500);
    });

    await act(async () => {
      await promise;
    });

    vi.useRealTimers();

    const assistant = result.current.messages[1];
    expect(assistant.content).toBe("Hello there! How are you? ");
    expect(assistant.streaming).toBe(false);
    expect(assistant.error).toBeFalsy();
    expect(assistant.stopped).toBeFalsy();
  }, 10_000);
});

describe("useChat — regenerate", () => {
  it("replaces the last assistant message without duplicating the user message", async () => {
    const firstReply = [
      { type: "stream_id", data: "s1" },
      tokenEvent("First "),
      { type: "done", data: "{}" },
    ];
    const secondReply = [
      { type: "stream_id", data: "s2" },
      tokenEvent("Second "),
      { type: "done", data: "{}" },
    ];

    mockFetch
      .mockReturnValueOnce(makeSseResponse(firstReply))
      .mockReturnValueOnce(makeSseResponse(secondReply));

    const { result } = renderHook(() => useChat());

    await act(async () => {
      await result.current.sendMessage("Tell me something");
    });

    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[1].content).toBe("First ");

    await act(async () => {
      await result.current.regenerate();
    });

    // Still 2 messages — user message not duplicated
    expect(result.current.messages).toHaveLength(2);
    expect(result.current.messages[0]).toMatchObject({ role: "user" });
    expect(result.current.messages[1].content).toBe("Second ");
  });
});
