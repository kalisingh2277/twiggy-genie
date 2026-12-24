"use client";

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";

/** The Web Speech API is not in TypeScript's DOM types yet, so describe the part we use. */
type Recognition = {
  lang: string; interimResults: boolean;
  start(): void; stop(): void; abort(): void;
  onresult: ((event: { results: ArrayLike<ArrayLike<{ transcript: string }> & { isFinal: boolean }> }) => void) | null;
  onerror: ((event: { error: string }) => void) | null;
  onend: (() => void) | null;
};
type SpeechWindow = { SpeechRecognition?: new () => Recognition; webkitSpeechRecognition?: new () => Recognition };

export type VoiceLanguage = "en-IN" | "hi-IN";

const recogniser = () => (window as SpeechWindow).SpeechRecognition ?? (window as SpeechWindow).webkitSpeechRecognition;
const subscribe = () => () => {};

const ERRORS: Record<string, string> = {
  "not-allowed": "Allow the microphone in your browser to speak to Genie.",
  "no-speech": "I didn't hear anything. Please try again.",
};

/** Speech in through the browser. `onText` gets words as they arrive, `onDone` the final sentence. */
export function useVoice({ onText, onDone }: { onText: (text: string) => void; onDone: (text: string) => void }) {
  const supported = useSyncExternalStore(subscribe, () => Boolean(recogniser()), () => false);
  const [listening, setListening] = useState(false);
  const [error, setError] = useState<string>();
  const active = useRef<Recognition | null>(null);

  useEffect(() => () => { active.current?.abort(); window.speechSynthesis?.cancel(); }, []);

  const listen = (language: VoiceLanguage) => {
    const Recogniser = recogniser();
    if (!Recogniser) return;
    window.speechSynthesis?.cancel(); // do not record our own voice
    setError(undefined);
    const recognition = new Recogniser();
    recognition.lang = language;
    recognition.interimResults = true;
    let heard = "";
    let failed = false;
    recognition.onresult = ({ results }) => {
      heard = Array.from(results, (r) => r[0]?.transcript ?? "").join("");
      onText(heard);
    };
    recognition.onerror = (event) => {
      failed = true;
      if (event.error !== "aborted") setError(ERRORS[event.error] ?? "Voice input stopped working. You can type instead.");
    };
    recognition.onend = () => {
      active.current = null;
      setListening(false);
      if (heard.trim() && !failed) onDone(heard.trim());
    };
    active.current = recognition;
    recognition.start();
    setListening(true);
  };

  const speak = useCallback((text: string) => {
    if (!window.speechSynthesis || !text) return;
    const utterance = new SpeechSynthesisUtterance(text.replaceAll("₹", "rupees "));
    utterance.lang = /\p{Script=Devanagari}/u.test(text) ? "hi-IN" : "en-IN";
    window.speechSynthesis.cancel();
    window.speechSynthesis.speak(utterance);
  }, []);

  return { supported, listening, error, listen, stop: () => active.current?.stop(), speak };
}
