import { createContext, useCallback, useContext, useMemo, useState, type ReactNode } from "react";
import { api } from "./api";
import type { AgentReply } from "./types";

export type Turn =
  | { role: "user"; text: string }
  | { role: "agent"; reply: AgentReply }
  | { role: "note"; text: string };

type Ctx = {
  open: boolean;
  voice: boolean;
  calling: boolean;
  openCall: () => void;
  closeCall: () => void;
  turns: Turn[];
  busy: boolean;
  openAgent: (opts?: { voice?: boolean; ask?: string }) => void;
  closeAgent: () => void;
  setVoice: (v: boolean) => void;
  send: (text: string) => Promise<AgentReply | null>;
  note: (text: string) => void;
};

const AgentCtx = createContext<Ctx | null>(null);

export function AgentProvider({ children }: { children: ReactNode }) {
  const [open, setOpen] = useState(false);
  const [voice, setVoice] = useState(false);
  const [turns, setTurns] = useState<Turn[]>([]);
  const [busy, setBusy] = useState(false);
  const [calling, setCalling] = useState(false);

  const send = useCallback(
    async (text: string) => {
      const t = text.trim();
      if (!t) return null;
      const next: Turn[] = [...turns, { role: "user", text: t }];
      setTurns(next);
      setBusy(true);
      try {
        const history = next
          .filter((x): x is Exclude<Turn, { role: "note" }> => x.role !== "note")
          .map((x) => (x.role === "user" ? { role: "user" as const, text: x.text } : { role: "agent" as const, text: x.reply.text }));
        const reply = await api.agent(history);
        setTurns((cur) => [...cur, { role: "agent", reply }]);
        return reply;
      } catch (e) {
        setTurns((cur) => [...cur, { role: "note", text: (e as Error).message }]);
        return null;
      } finally {
        setBusy(false);
      }
    },
    [turns],
  );

  const value = useMemo<Ctx>(
    () => ({
      open,
      voice,
      calling,
      openCall: () => { setOpen(false); setVoice(false); setCalling(true); },
      closeCall: () => setCalling(false),
      turns,
      busy,
      openAgent: (opts) => {
        setOpen(true);
        if (opts?.voice) setVoice(true);
        if (opts?.ask) void send(opts.ask);
      },
      closeAgent: () => {
        setOpen(false);
        setVoice(false);
      },
      setVoice,
      send,
      note: (text) => setTurns((cur) => [...cur, { role: "note", text }]),
    }),
    [open, voice, calling, turns, busy, send],
  );
  return <AgentCtx.Provider value={value}>{children}</AgentCtx.Provider>;
}

export const useAgent = () => {
  const c = useContext(AgentCtx);
  if (!c) throw new Error("useAgent outside AgentProvider");
  return c;
};
