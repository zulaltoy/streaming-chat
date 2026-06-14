import { useState, useCallback, useRef } from "react";
import { v4 as uuidv4 } from "uuid";

const API_URL = import.meta.env.VITE_API_URL || "http://localhost:3001";
const STORAGE_KEY = "streaming_chat_messages";

function loadMessages() {
  try {
    const stored = localStorage.getItem(STORAGE_KEY);
    return stored ? JSON.parse(stored) : [];
  } catch {
    return [];
  }
}

function saveMessages(messages) {
  try {
    const toSave = messages.map((m) => ({ ...m, streaming: false }));
    localStorage.setItem(STORAGE_KEY, JSON.stringify(toSave));
  } catch {}
}

function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

// Reads an SSE stream and fires callbacks for each event type.
// Returns "done", "stopped", or "ended" (connection closed without a terminal event).
async function readSSEStream(reader, { onStreamId, onToken, onDone, onStopped } = {}) {
  const decoder = new TextDecoder();
  let buffer = "";

  while (true) {
    const { value, done } = await reader.read();
    if (done) break;

    buffer += decoder.decode(value, { stream: true });
    const parts = buffer.split("\n\n");
    buffer = parts.pop();

    for (const block of parts) {
      const lines = block.trim().split("\n");
      let eventType = "message";
      let data = "";
      for (const line of lines) {
        if (line.startsWith("event: ")) eventType = line.slice(7).trim();
        else if (line.startsWith("data: ")) data = line.slice(6).trim();
      }

      if (eventType === "stream_id") {
        onStreamId?.(data);
      } else if (eventType === "token") {
        try {
          const parsed = JSON.parse(data);
          if (parsed.token) onToken?.(parsed.token);
        } catch {}
      } else if (eventType === "done") {
        onDone?.();
        return "done";
      } else if (eventType === "stopped") {
        onStopped?.();
        return "stopped";
      }
    }
  }

  return "ended";
}

export function useChat() {
  const [messages, setMessages] = useState(loadMessages);
  const [isStreaming, setIsStreaming] = useState(false);
  const [isReconnecting, setIsReconnecting] = useState(false);
  const [error, setError] = useState(null);
  const streamIdRef = useRef(null);
  const abortControllerRef = useRef(null);
  const tokenCountRef = useRef(0);

  const updateMessages = useCallback((updater) => {
    setMessages((prev) => {
      const next = typeof updater === "function" ? updater(prev) : updater;
      saveMessages(next);
      return next;
    });
  }, []);

  const sendMessage = useCallback(
    async (text, isRegenerate = false) => {
      if (isStreaming) return;

      setError(null);
      setIsStreaming(true);
      setIsReconnecting(false);
      tokenCountRef.current = 0;

      const userMessage = { id: uuidv4(), role: "user", content: text };
      const assistantId = uuidv4();

      if (!isRegenerate) {
        updateMessages((prev) => [
          ...prev,
          userMessage,
          { id: assistantId, role: "assistant", content: "", streaming: true },
        ]);
      } else {
        updateMessages((prev) => {
          const base =
            prev[prev.length - 1]?.role === "assistant" ? prev.slice(0, -1) : prev;
          return [...base, { id: assistantId, role: "assistant", content: "", streaming: true }];
        });
      }

      const abortController = new AbortController();
      abortControllerRef.current = abortController;

      const markDone = () =>
        updateMessages((prev) =>
          prev.map((m) => (m.id === assistantId ? { ...m, streaming: false } : m))
        );

      const markStopped = () =>
        updateMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, streaming: false, stopped: true } : m
          )
        );

      const appendToken = (token) => {
        tokenCountRef.current++;
        updateMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, content: m.content + token } : m
          )
        );
      };

      let completed = false;
      const MAX_RETRIES = 3;

      try {
        const response = await fetch(`${API_URL}/api/chat`, {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ message: text }),
          signal: abortController.signal,
        });

        if (!response.ok) throw new Error(`HTTP ${response.status}`);

        const result = await readSSEStream(response.body.getReader(), {
          onStreamId: (id) => { streamIdRef.current = id; },
          onToken: appendToken,
          onDone: markDone,
          onStopped: markStopped,
        });

        completed = result === "done" || result === "stopped";
      } catch (err) {
        if (err.name === "AbortError") {
          markStopped();
          completed = true;
        }
        // non-abort errors fall through to the reconnect loop below
      }

      // Reconnect loop: runs when the connection drops unexpectedly
      if (!completed && streamIdRef.current && !abortController.signal.aborted) {
        let retries = 0;
        while (retries < MAX_RETRIES && !completed && !abortController.signal.aborted) {
          retries++;
          setIsReconnecting(true);
          await sleep(1000 * retries); // 1s, 2s, 3s

          if (abortController.signal.aborted) break;

          try {
            const resumeRes = await fetch(
              `${API_URL}/api/resume/${streamIdRef.current}?from=${tokenCountRef.current}`,
              { signal: abortController.signal }
            );

            if (!resumeRes.ok) break;

            setIsReconnecting(false);
            const result = await readSSEStream(resumeRes.body.getReader(), {
              onToken: appendToken,
              onDone: markDone,
              onStopped: markStopped,
            });

            completed = result === "done" || result === "stopped";
          } catch (reconnectErr) {
            if (reconnectErr.name === "AbortError") {
              markStopped();
              completed = true;
            }
            // otherwise keep retrying
          }
        }
      }

      if (!completed) {
        setError("Connection error. Please try again.");
        updateMessages((prev) =>
          prev.map((m) =>
            m.id === assistantId ? { ...m, streaming: false, error: true } : m
          )
        );
      }

      setIsReconnecting(false);
      setIsStreaming(false);
      streamIdRef.current = null;
      abortControllerRef.current = null;
      tokenCountRef.current = 0;
    },
    [isStreaming, updateMessages]
  );

  const stopStream = useCallback(async () => {
    const streamId = streamIdRef.current;

    if (abortControllerRef.current) {
      abortControllerRef.current.abort();
    }

    if (streamId) {
      try {
        await fetch(`${API_URL}/api/chat/${streamId}`, { method: "DELETE" });
      } catch {}
    }
  }, []);

  const regenerate = useCallback(() => {
    const userMessages = messages.filter((m) => m.role === "user");
    if (userMessages.length === 0 || isStreaming) return;
    const lastUserMessage = userMessages[userMessages.length - 1];
    sendMessage(lastUserMessage.content, true);
  }, [messages, isStreaming, sendMessage]);

  const clearMessages = useCallback(() => {
    updateMessages([]);
  }, [updateMessages]);

  return {
    messages,
    isStreaming,
    isReconnecting,
    error,
    sendMessage,
    stopStream,
    regenerate,
    clearMessages,
  };
}
