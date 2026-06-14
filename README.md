# Maya Travel — Streaming Chat

A chat application where the assistant's replies stream in word-by-word, like ChatGPT. Built with React + Node.js/Express using Server-Sent Events.

## Bonus Points Covered

| Feature | Status |
|---|---|
| Persist conversations (localStorage) | ✅ |
| Resume after reconnect | ✅ |
| Regenerate last response | ✅ |
| Tests (cancellation + reconciliation) | ✅ |
| Docker + docker-compose | ✅ |

## Running Locally

### Option 1 — Docker (recommended)

```bash
docker compose up --build
```

- Frontend: http://localhost
- Backend: http://localhost:3001

### Option 2 — Native

**Backend**
```bash
cd backend
npm install
npm run dev
```

**Frontend** (in a separate terminal)
```bash
cd frontend
npm install
npm run dev
```

- Frontend: http://localhost:5173
- Backend: http://localhost:3001

## Running Tests

**Backend** — proves server-side cancellation and resume:
```bash
cd backend
npm test
```

**Frontend** — proves state reconciliation after failures:
```bash
cd frontend
npm test
```

## Time Spent

~5 hours
