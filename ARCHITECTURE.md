# Architecture 

## Overview

The app has two parts:

- **Frontend** — React (Vite). The user types a message and sees the response appear word by word.
- **Backend** — Node.js / Express. Receives the message, generates a response, and sends it in chunks.

```
User → React → POST /api/chat → Express → SSE stream → React
```

---

## Message Flow

1. User sends a message.
2. Frontend immediately opens an empty assistant bubble (before the response arrives).
3. Backend generates the response word by word and sends it via SSE (Server-Sent Events).
4. Frontend appends each word as it arrives — the user sees the response being typed out.
5. Backend sends a done signal and the stream closes.

---

## Why SSE instead of WebSocket?

Server → client one-way communication is all we need, so we used SSE.

| SSE | WebSocket |
|---|---|
| No extra library needed | Requires additional setup |
| Works over standard HTTP | Requires a special upgrade handshake |
| Simpler server code | More complex lifecycle |

WebSocket is the right choice when both sides need to send messages continuously. That's not the case here.

---

## Stop Button

When the user clicks Stop, two things happen simultaneously:

1. **Client side:** `AbortController.abort()` is called — the fetch connection is dropped immediately and no more tokens are read.
2. **Server side:** A `DELETE /api/chat/:id` request is sent to the backend.

On the server, each active stream has a buffer object `{ tokens: [], done: false, cancelled: false }`. The DELETE handler sets `buffer.cancelled = true`. The token generation loop checks this flag before every word — when it sees `cancelled: true`, it breaks out of the loop and stops producing tokens. The pipe function also checks the flag and sends a `stopped` event to close the stream cleanly.

This means Stop is not just a UI trick — the server genuinely stops working on that response.

---

## What Happens When the Connection Drops?

The backend keeps generating the response even if the connection drops (stored in a buffer).

When the frontend reconnects, it resumes from where it left off via `GET /api/resume/:id?from=N` — the user doesn't miss anything.

- Up to 3 retries (with 1s → 2s → 3s backoff).
- If all retries fail, the message is marked as an error and the partial text is preserved.
- The buffer is cleared after 30 seconds; resuming is not possible after that window.

## Failure Cases

**Handled:**
- Connection drops mid-stream → reconnect with up to 3 retries, resume from the last received token
- User clicks Stop → server stops generating, partial message stays visible marked as "Stopped"
- Server returns a non-200 response → error state shown, partial message preserved
- All retries exhausted → message marked as error, user can retry manually
- Page refresh → messages restored from localStorage

**Knowingly left out:**
- Resume after the 30-second buffer window → the stream ID expires and the partial message stays as-is
- Concurrent sessions (same user, two tabs) → no synchronization between tabs
- Server restart mid-stream → buffer is in-memory, so it's lost on restart; the client will exhaust retries and show an error
