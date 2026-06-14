import { TypingIndicator } from "./TypingIndicator";

export function Message({ message }) {
  const { role, content, streaming, stopped, error } = message;
  const isUser = role === "user";
  const isEmpty = !content && streaming;

  return (
    <div className={`flex gap-2 items-end ${isUser ? "flex-row-reverse" : "flex-row"}`}>
      {!isUser && (
        <div className="w-7 h-7 rounded-full bg-violet-600 flex items-center justify-center flex-shrink-0 text-sm">
          🧳
        </div>
      )}

      <div className={`max-w-[80%] ${isUser ? "" : ""}`}>
        <div
          className={`rounded-2xl px-4 py-2.5 ${
            isUser
              ? "bg-violet-600 text-white rounded-br-sm"
              : "bg-white text-gray-800 rounded-bl-sm shadow-sm border border-gray-100"
          }`}
        >
          {isEmpty ? (
            <TypingIndicator />
          ) : (
            <p className="text-sm leading-relaxed whitespace-pre-wrap break-words">
              {content}
              {streaming && content && (
                <span className="inline-block w-0.5 h-[1em] bg-violet-400 ml-0.5 align-text-bottom animate-pulse" />
              )}
            </p>
          )}

          {stopped && (
            <span className="inline-block mt-1.5 text-xs bg-amber-50 text-amber-700 rounded-full px-2 py-0.5 border border-amber-100">
              Stopped
            </span>
          )}
          {error && (
            <span className="inline-block mt-1.5 text-xs bg-red-50 text-red-700 rounded-full px-2 py-0.5 border border-red-100">
              Error
            </span>
          )}
        </div>
      </div>
    </div>
  );
}
