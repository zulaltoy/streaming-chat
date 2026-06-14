import { useEffect, useRef } from "react";
import { Message } from "./Message";

export function ChatWindow({ messages }) {
  const bottomRef = useRef(null);

  useEffect(() => {
    bottomRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  return (
    <div className="flex-1 overflow-y-auto bg-gray-50 px-4 py-4 space-y-3">
      <div className="flex gap-2 items-end">
        <div className="w-7 h-7 rounded-full bg-violet-600 flex items-center justify-center flex-shrink-0 text-sm">
          👩🏻‍🦱
        </div>
        <div className="max-w-[80%] bg-white rounded-2xl rounded-bl-sm shadow-sm border border-gray-100 px-4 py-2.5">
          <p className="text-sm text-gray-800 leading-relaxed">Hi, I’m Maya, the AI agent for travel companies! I can show you how I can empower your team to provide an even better experience to your travelers, and answer any questions you may have.</p>
        </div>
      </div>
      <div className="flex gap-2 items-end">
        <div className="w-7 h-7 rounded-full bg-violet-600 flex items-center justify-center flex-shrink-0 text-sm">
          👩🏻‍🦱
        </div>
        <div className="max-w-[80%] bg-white rounded-2xl rounded-bl-sm shadow-sm border border-gray-100 px-4 py-2.5">
          <p className="text-sm text-gray-800 leading-relaxed">How can I help?</p>
        </div>
      </div>
      {messages.map((msg) => (
        <Message key={msg.id} message={msg} />
      ))}
      <div ref={bottomRef} />
    </div>
  );
}
