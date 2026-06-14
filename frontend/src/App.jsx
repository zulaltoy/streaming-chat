import { useState } from "react";
import { useChat } from "./hooks/useChat";
import { ChatWindow } from "./components/ChatWindow";
import { InputBar } from "./components/InputBar";

export default function App() {
  const { messages, isStreaming, isReconnecting, error, sendMessage, stopStream, regenerate, clearMessages } = useChat();
  const [minimized, setMinimized] = useState(false);

  return (
    <div className="flex items-center justify-center min-h-screen bg-slate-200 p-4">
      <div
        className="flex flex-col w-full max-w-sm rounded-2xl bg-white shadow-2xl overflow-hidden transition-all duration-300"
        style={{ height: minimized ? "auto" : "620px" }}
      >
        {/* Header */}
        <header className="flex items-center justify-between px-4 py-3 flex-shrink-0" style={{ background: "linear-gradient(135deg, #6d28d9 0%, #7c3aed 100%)" }}>
          <div className="flex items-center gap-3">
            <div className="w-10 h-10 rounded-full bg-white/20 border-2 border-white/40 flex items-center justify-center text-xl flex-shrink-0">
              👩🏻‍🦱
            </div>
            <div>
              <div className="flex items-center gap-1.5">
                <h1 className="font-bold text-white text-sm leading-tight">Maya</h1>
                <span className="w-2 h-2 rounded-full bg-emerald-400 inline-block" />
              </div>
            </div>
          </div>
          <div className="flex items-center gap-1">
              <p className="text-xs text-white/60 leading-tight">Powered by <span className="font-bold">Maya</span></p>

            <button
              onClick={clearMessages}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors text-lg leading-none"
              title="Menu"
            >
              ···
            </button>
            <button
              onClick={() => setMinimized((v) => !v)}
              className="w-8 h-8 rounded-full flex items-center justify-center text-white/70 hover:text-white hover:bg-white/10 transition-colors"
              title={minimized ? "Expand" : "Minimize"}
            >
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round">
                {minimized
                  ? <polyline points="5 15 12 8 19 15" />
                  : <line x1="5" y1="12" x2="19" y2="12" />
                }
              </svg>
            </button>
          </div>
        </header>

        {!minimized && isReconnecting && (
          <div className="px-4 py-2 text-xs text-amber-600 bg-amber-50 border-b border-amber-100 flex-shrink-0 flex items-center gap-2">
            <svg className="animate-spin" width="10" height="10" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5">
              <path d="M21 12a9 9 0 1 1-6.219-8.56" />
            </svg>
            Reconnecting...
          </div>
        )}

        {!minimized && error && (
          <div className="px-4 py-2 text-xs text-red-600 bg-red-50 border-b border-red-100 flex-shrink-0">
            {error}
          </div>
        )}

        {!minimized && <ChatWindow messages={messages} />}

        {!minimized && (
          <InputBar
            onSend={sendMessage}
            onStop={stopStream}
            onRegenerate={regenerate}
            isStreaming={isStreaming}
            canRegenerate={messages.some((m) => m.role === "assistant")}
          />
        )}
      </div>
    </div>
  );
}
