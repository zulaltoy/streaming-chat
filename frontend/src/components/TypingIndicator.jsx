export function TypingIndicator() {
  return (
    <div className="flex gap-1 items-center py-0.5">
      <span className="w-2 h-2 rounded-full bg-gray-300 animate-bounce [animation-delay:-0.3s]" />
      <span className="w-2 h-2 rounded-full bg-gray-300 animate-bounce [animation-delay:-0.15s]" />
      <span className="w-2 h-2 rounded-full bg-gray-300 animate-bounce" />
    </div>
  );
}
