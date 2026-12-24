"use client";

import { useChat } from "@ai-sdk/react";
import { DefaultChatTransport, type DynamicToolUIPart, type UIMessage } from "ai";
import { useEffect, useRef, useState } from "react";
import { api } from "./api";
import { CartPanel } from "./cart-panel";
import { OrderTracker } from "./order-tracker";
import { ToolTrace } from "./tool-trace";
import type { Cart, Order, Placed, Preview } from "./types";
import { useVoice, type VoiceLanguage } from "./use-voice";

type Props = {
  name: string;
  profile: { diet: string; allergens: string[]; city: string };
  initialCart: Cart;
  usual?: { name: string; restaurant: string };
  /** A suggestion that suits the time of day. */
  idea: string;
};

const transport = new DefaultChatTransport({ api: "/api/chat" });

function errorText(error: Error) {
  try {
    return (JSON.parse(error.message) as { error: { message: string } }).error.message;
  } catch {
    return "Genie could not finish that. Please try again.";
  }
}

const finishedTools = (messages: UIMessage[]) =>
  messages.flatMap((m) => m.parts).filter((p): p is DynamicToolUIPart => p.type === "dynamic-tool" && p.state === "output-available");

export function Chat({ name, profile, initialCart, usual, idea }: Props) {
  const speakNext = useRef(false);
  const { messages, sendMessage, status, error, stop } = useChat({
    transport,
    // Someone who spoke gets a spoken answer. Someone who typed does not.
    onFinish: ({ message, isError, isAbort }) => {
      if (!speakNext.current || isError || isAbort) return;
      voice.speak(message.parts.flatMap((p) => (p.type === "text" ? [p.text] : [])).at(-1) ?? "");
    },
  });
  const [input, setInput] = useState("");
  const [cart, setCart] = useState(initialCart);
  const end = useRef<HTMLDivElement>(null);
  const busy = status === "submitted" || status === "streaming";

  // Refresh the cart after every finished tool call, so it moves while Genie works.
  const toolCount = finishedTools(messages).length;
  useEffect(() => {
    if (toolCount) api<Cart>("/api/cart").then(setCart, () => {});
  }, [toolCount]);

  useEffect(() => { end.current?.scrollIntoView({ block: "end" }); }, [messages, status]);

  const send = (text: string, spoken = false) => {
    if (!text.trim() || busy) return;
    speakNext.current = spoken;
    void sendMessage({ text });
    setInput("");
  };

  const [language, setLanguage] = useState<VoiceLanguage>("en-IN");
  const voice = useVoice({ onText: setInput, onDone: (text) => send(text, true) });

  const suggestions = [
    idea,
    usual && `My usual ${usual.name} from ${usual.restaurant}`,
    "Something spicy under ₹300 that arrives in 30 minutes",
    "Kuch halka khana chahiye, jaldi",
  ].filter((s): s is string => Boolean(s));

  const last = messages.at(-1);
  // Show Yes and No only while an answer is due: the newest message holds an unanswered confirmation.
  const awaitingYes = !busy && last?.role === "assistant" && finishedTools([last]).some((p) => {
    const output = p.output as Partial<Preview & Placed>;
    return Boolean(output.confirmation_id);
  }) && cart.items.length > 0;

  return (
    <div className="mx-auto grid max-w-6xl gap-6 px-4 py-6 lg:grid-cols-[1fr_20rem]">
      <section aria-label="Chat with Genie" className="flex min-h-[60dvh] lg:min-h-[calc(100dvh-7rem)] flex-col">
        <div className="flex-1 space-y-6 pb-4">
          {messages.length === 0 && (
            <div className="space-y-4 pt-6">
              <h1 className="text-3xl font-semibold tracking-tight">What are you in the mood for, {name}?</h1>
              <p className="text-muted">
                Keeping to: {profile.diet} food in {profile.city}
                {profile.allergens.length > 0 && `, no ${profile.allergens.join(", ").replaceAll("_", " ")}`}.
              </p>
              <div className="flex flex-wrap gap-2">
                {suggestions.map((s) => <button key={s} className="btn-quiet text-left font-normal" onClick={() => send(s)}>{s}</button>)}
              </div>
            </div>
          )}
          {messages.map((message) => <Message key={message.id} message={message} />)}
          {status === "submitted" && <p className="text-muted" role="status">Thinking...</p>}
          {error && <p role="alert" className="text-red-700">{errorText(error)}</p>}
          {voice.error && <p role="alert" className="text-red-700">{voice.error}</p>}
          {awaitingYes && (
            <div className="flex gap-2">
              <button className="btn" onClick={() => send("Yes, place the order")}>Yes, order it</button>
              <button className="btn-quiet" onClick={() => send("No, not yet")}>Not yet</button>
            </div>
          )}
          <div ref={end} />
        </div>
        <form className="sticky bottom-0 flex flex-wrap justify-end gap-2 bg-paper py-3 sm:flex-nowrap" onSubmit={(e) => { e.preventDefault(); send(input); }}>
          <input className="field max-sm:basis-full" aria-label="Message Genie" placeholder="Type what you want to eat" value={input} maxLength={1000}
            onChange={(e) => setInput(e.target.value)} />
          {voice.supported && !busy && (
            <>
              <select className="rounded-lg border border-line bg-white px-2" aria-label="Voice language" value={language}
                onChange={(e) => setLanguage(e.target.value as VoiceLanguage)}>
                <option value="en-IN">EN</option>
                <option value="hi-IN">हिं</option>
              </select>
              <button type="button" className="btn-quiet" aria-pressed={voice.listening}
                onClick={() => (voice.listening ? voice.stop() : voice.listen(language))}>
                {voice.listening ? "Listening..." : "Speak"}
              </button>
            </>
          )}
          {busy ? <button type="button" className="btn-quiet" onClick={() => stop()}>Stop</button> : <button className="btn" disabled={!input.trim()}>Send</button>}
        </form>
      </section>
      <aside className="order-first lg:sticky lg:top-6 lg:order-none lg:self-start">
        <CartPanel cart={cart} onChange={setCart} busy={busy} />
      </aside>
    </div>
  );
}

function Message({ message }: { message: UIMessage }) {
  if (message.role === "user") {
    return (
      <p className="ml-auto w-fit max-w-[85%] whitespace-pre-wrap rounded-2xl bg-brand px-4 py-2 text-white">
        {message.parts.map((p) => (p.type === "text" ? p.text : "")).join("")}
      </p>
    );
  }
  return (
    <div className="max-w-[95%] space-y-2">
      {message.parts.map((part, i) => {
        if (part.type === "text") return part.text && <p key={i} className="whitespace-pre-wrap">{part.text}</p>;
        if (part.type !== "dynamic-tool") return null;
        const order = placedOrder(part);
        return <div key={part.toolCallId} className="space-y-2"><ToolTrace part={part} />{order && <OrderTracker initial={order} />}</div>;
      })}
    </div>
  );
}

function placedOrder(part: DynamicToolUIPart): Order | undefined {
  return part.toolName === "place_order" && part.state === "output-available" ? (part.output as Placed).order : undefined;
}
