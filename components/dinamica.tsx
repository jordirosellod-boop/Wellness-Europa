"use client";

import { useCallback, useEffect, useState } from "react";
import { haptic } from "@/lib/feel";
import { fetchMyCounts, fetchQuestions, MAX_LEN, MAX_TEXT, sendAnswer, type Question } from "@/lib/dinamica";

/** Jugadora: les preguntes obertes de la dinàmica d’equip. Respon sense nom; es refresca sola. */
export function DinamicaCard() {
  const [qs, setQs] = useState<Question[]>([]);
  const [mine, setMine] = useState<Map<string, number>>(new Map());
  const load = useCallback(() => {
    Promise.all([fetchQuestions(), fetchMyCounts()]).then(([q, m]) => { setQs(q.filter((x) => x.is_open)); setMine(m); }, () => {});
  }, []);
  useEffect(() => {
    load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") load(); }, 8000);
    return () => window.clearInterval(t);
  }, [load]);
  if (!qs.length) return null;
  return (
    <section className="card dyn-card">
      <div className="dyn-h">
        <span className="dyn-lock" aria-hidden="true">
          <svg viewBox="0 0 24 24" width="20" height="20" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round"><rect x="5" y="11" width="14" height="10" rx="2" /><path d="M8 11V7a4 4 0 0 1 8 0v4" /></svg>
        </span>
        <div><b>Dinàmica d’equip</b><small>Anònim: ningú sap qui ha escrit què, ni l’staff.</small></div>
      </div>
      {qs.map((q) => <DinamicaQuestion key={q.id} q={q} sent={mine.get(q.id) ?? 0} onSent={load} />)}
    </section>
  );
}

function DinamicaQuestion({ q, sent, onSent }: { q: Question; sent: number; onSent: () => void }) {
  const [text, setText] = useState("");
  const [busy, setBusy] = useState(false);
  const [msg, setMsg] = useState<string | null>(null);
  const [ok, setOk] = useState(false);
  const done = q.kind === "scale" ? sent >= 1 : sent >= MAX_TEXT;

  async function send(body: string | null, score: number | null) {
    setBusy(true); setMsg(null);
    try { await sendAnswer(q.id, body, score); haptic(); setText(""); setOk(true); onSent(); }
    catch (e) { setMsg(e instanceof Error ? e.message : String(e)); }
    finally { setBusy(false); }
  }

  return (
    <div className="dyn-q">
      <p className="dyn-prompt">{q.prompt}</p>
      {done ? (
        <p className="dyn-done">{q.kind === "scale" ? "Gràcies! La teva nota ja hi és." : "Gràcies! Ja has enviat les 3 respostes."}</p>
      ) : q.kind === "scale" ? (
        <div className="dyn-scale" role="group" aria-label="Nota de l’1 al 10">
          {Array.from({ length: 10 }, (_, i) => i + 1).map((n) => (
            <button key={n} type="button" disabled={busy} onClick={() => void send(null, n)}>{n}</button>
          ))}
        </div>
      ) : (
        <form onSubmit={(e) => { e.preventDefault(); if (text.trim()) void send(text.trim(), null); }}>
          <textarea id={`dyn-${q.id}`} value={text} maxLength={MAX_LEN} rows={3} placeholder="Escriu el que penses…" onChange={(e) => { setText(e.target.value); setOk(false); }} />
          <div className="dyn-row">
            <small className="muted">{sent > 0 ? `Enviades: ${sent} de ${MAX_TEXT}` : `Pots enviar fins a ${MAX_TEXT} respostes`}</small>
            <button type="submit" className="btn small" disabled={busy || !text.trim()}>{busy ? "Enviant…" : "Envia"}</button>
          </div>
        </form>
      )}
      {ok && !done && <p className="dyn-ok">Enviada ✓</p>}
      {msg && <p className="msg error">{msg}</p>}
    </div>
  );
}
