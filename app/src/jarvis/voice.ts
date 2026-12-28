import { useEffect, useRef, useState } from "react";
import { spokenCommand, type Mode } from "./memory.ts";
import { isTauri, invoke } from "@tauri-apps/api/core";
import { fastTalkApi as api, errorMessage } from "../bridge";

type Recognition = {
  start(): void;
  abort(): void;
  interimResults: boolean;
  lang: string;
  onresult: (event: {
    results: ArrayLike<{ isFinal: boolean; 0: { transcript: string } }>;
  }) => void;
  onerror: (event: { error: string }) => void;
  onend: () => void;
};
type SpeechWindow = Window & {
  webkitSpeechRecognition?: new () => Recognition;
  SpeechRecognition?: new () => Recognition;
};
export const desktop = isTauri();

export function useVoice(
  ask: (q: string) => void,
  setup: () => void,
  live = false,
  mode: Mode = "open",
  piper = false,
) {
  const operation = useRef(0);
  const inputMode = useRef(mode);
  inputMode.current = mode;
  const [listening, setListening] = useState(false);
  const [speaking, setSpeaking] = useState(false);
  const [error, setError] = useState("");
  const [partial, setPartial] = useState("");
  const [enabled, setEnabled] = useState(false);
  const [busy, setBusy] = useState(false);
  const session = useRef("");
  const mic = useRef<Recognition | null>(null);
  const timings = useRef<number[]>([]);
  const latest = useRef(ask);
  latest.current = ask;
  const speechId = useRef(0);
  useEffect(() => {
    if (!desktop)
      return () => {
        mic.current?.abort();
        window.speechSynthesis?.cancel();
      };
    const subs = [
      api.onQuestion((key, q) => {
        if (session.current === key) {
          const command = spokenCommand(inputMode.current, q);
          if (command) latest.current(command);
        }
      }),
      api.onAudible((key, at) => {
        if (session.current === key) timings.current.push(Date.now() - at);
      }),
      api.onEngineSnapshot((s) => {
        if (!session.current) return;
        setSpeaking(s.state === "speaking");
        setPartial(
          inputMode.current === "wake"
            ? spokenCommand("wake", s.partialTranscript || "")
            : s.partialTranscript,
        );
        if (s.state === "faulted" || s.state === "idle") {
          setEnabled(false);
          session.current = "";
          setListening(false);
          setError(s.lastError ?? "");
        }
      }),
    ];
    return () => {
      subs.forEach((p) => void p.then((off) => off()));
      if (session.current) void api.conversationStop();
    };
  }, []);
  function interrupt() {
    speechId.current++;
    if (session.current)
      void api.conversationInterrupt().catch((e) => setError(errorMessage(e)));
    else window.speechSynthesis?.cancel();
    setSpeaking(false);
  }
  async function stop() {
    operation.current++;
    setError("");
    const previous = mic.current;
    mic.current = null;
    previous?.abort();
    interrupt();
    setPartial("");
    setListening(false);
    if (live) await invoke("desktop_push", { enable: false }).catch(() => {});
    if (session.current || live) {
      setEnabled(false);
      session.current = "";
      await api.conversationStop();
    }
    if (live) {
      await api.audioStop();
      await api.runtimeStop();
    }
  }
  async function toggleMic() {
    setError("");
    if (listening) {
      await stop();
      if (desktop) setEnabled(false);
      return;
    }
    if (desktop) {
      setBusy(true);
      const op = ++operation.current;
      try {
        if (live) {
          await invoke("desktop_voice");
          const until = Date.now() + 60000;
          while (true) {
            if (op !== operation.current) return;
            const s = await api.runtimeStatus();
            if (s.speech?.state === "ready" && s.kokoro?.state === "ready")
              break;
            if (
              Date.now() > until ||
              s.speech?.state === "failed" ||
              s.kokoro?.state === "failed"
            )
              throw Error("Local speech could not start.");
            await new Promise((resolve) => setTimeout(resolve, 180));
          }
          if (op !== operation.current) return;
          await api.audioStart({
            inputDeviceId: null,
            outputDeviceId: null,
            startMuted: mode === "push",
          });
          if (mode === "push" && op === operation.current)
            await invoke("desktop_push", { enable: true });
          if (op !== operation.current) return;
        }
        const id = crypto.randomUUID();
        const state = await api.workflowStart(id);
        if (op !== operation.current) return;
        if (state.state !== "listening")
          throw Error("Stop the current conversation first.");
        session.current = id;
        setListening(true);
        setEnabled(true);
      } catch (e) {
        if (op === operation.current) {
          setError(errorMessage(e));
          if (!live) setup();
        }
      } finally {
        if (live && !session.current) {
          await invoke("desktop_push", { enable: false }).catch(() => {});
          await api.conversationStop().catch(() => {});
          await api.audioStop().catch(() => {});
          await api.runtimeStop().catch(() => {});
        }
        setBusy(false);
      }
      return;
    }
    const w = window as SpeechWindow;
    const Recognition = w.SpeechRecognition ?? w.webkitSpeechRecognition;
    if (!Recognition) {
      setError(
        "Speech input is unavailable here. Type a question or use FastTalk desktop.",
      );
      return;
    }
    interrupt();
    const r = (mic.current = new Recognition());
    r.lang = "en-US";
    r.interimResults = true;
    r.onresult = (e) => {
      if (mic.current !== r) return;
      const result = e.results[e.results.length - 1];
      if (result.isFinal) {
        setPartial("");
        latest.current(result[0].transcript);
      } else setPartial(result[0].transcript);
    };
    r.onend = () => {
      if (mic.current !== r) return;
      mic.current = null;
      setListening(false);
      setPartial("");
    };
    r.onerror = (e) => {
      if (e.error !== "aborted")
        setError("Microphone: " + e.error + ". You can still type.");
    };
    try {
      r.start();
      setListening(true);
      setEnabled(true);
    } catch (e) {
      setError(errorMessage(e));
    }
  }
  function speak(text: string, at: number) {
    if (!enabled) return;
    if (session.current) {
      void api
        .workflowSpeak(session.current, text, at, piper)
        .catch((e) => setError(errorMessage(e)));
      return;
    }
    if (desktop || !window.speechSynthesis) {
      setError(
        desktop
          ? "Start the local microphone for neural speech."
          : "Voice output is unavailable.",
      );
      return;
    }
    interrupt();
    const id = speechId.current;
    const u = new SpeechSynthesisUtterance(text);
    u.lang = "en-US";
    u.onstart = () => {
      if (id === speechId.current) {
        setSpeaking(true);
        timings.current.push(Date.now() - at);
      }
    };
    u.onend = u.onerror = () => {
      if (id === speechId.current) setSpeaking(false);
    };
    window.speechSynthesis.speak(u);
  }
  return {
    listening,
    speaking,
    busy,
    partial,
    error,
    enabled,
    stop,
    interrupt,
    toggleMic,
    speak,
    timings,
    toggleSound: () => {
      setError("");
      if (enabled) interrupt();
      if (!enabled && desktop && !listening) {
        setError("Start the microphone to enable local workflow voice.");
        return;
      }
      setEnabled(!enabled);
    },
  };
}
