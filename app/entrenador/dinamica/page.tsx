"use client";

import { useCallback, useEffect, useRef, useState, type FormEvent } from "react";
import { Loading } from "@/components/loading";
import { CoachShell, Footer } from "@/components/ui";
import { addQuestions, deleteQuestion, fetchAnswers, fetchQuestions, hideAnswer, PRESET, scaleStats, setOpen, type Answer, type Question } from "@/lib/dinamica";

export default function DinamicaPage() {
  return (
    <>
      <CoachShell>{() => <Dinamica />}</CoachShell>
      <Footer />
    </>
  );
}

function Dinamica() {
  const [qs, setQs] = useState<Question[] | null>(null);
  const [answers, setAnswers] = useState<Answer[]>([]);
  const [err, setErr] = useState<string | null>(null);
  const [screen, setScreen] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const order = useRef(new Map<string, number>());

  const load = useCallback(() => Promise.all([fetchQuestions(), fetchAnswers()]).then(([q, a]) => {
    // Les respostes noves van al final (la base de dades no en guarda l’hora, perquè siguin anònimes).
    for (const x of a) if (!order.current.has(x.id)) order.current.set(x.id, order.current.size);
    setQs(q);
    setAnswers([...a].sort((x, y) => (order.current.get(x.id) ?? 0) - (order.current.get(y.id) ?? 0)));
    setErr(null);
  }, (e) => setErr(e instanceof Error ? e.message : String(e))), []);
  useEffect(() => {
    void load();
    const t = window.setInterval(() => { if (document.visibilityState === "visible") void load(); }, 3000);
    return () => window.clearInterval(t);
  }, [load]);

  async function run(f: () => Promise<void>) {
    setBusy(true);
    try { await f(); await load(); } catch (e) { setErr(e instanceof Error ? e.message : String(e)); } finally { setBusy(false); }
  }

  /** Obre aquesta pregunta i tanca les altres (a la dinàmica se’n fa una cada vegada). */
  const openOnly = (id: string) => run(() => setOpen((qs ?? []).filter((q) => q.is_open && q.id !== id).map((q) => q.id), false).then(() => setOpen([id], true)));

  if (!qs) return err ? <p className="msg error">{err}</p> : <Loading />;
  const byQ = (id: string) => answers.filter((a) => a.question_id === id);
  const cur = screen ? qs.find((q) => q.id === screen) : null;

  return (
    <>
      <h1>Dinàmica d’equip</h1>
      <p className="muted">Obre una pregunta i les jugadores la veuen a l’inici de l’app. Responen <b>sense nom</b>: la base de dades no guarda qui ni quan. Toca <b>Pantalla</b> per projectar les respostes en directe.</p>
      {err && <p className="msg error">{err}</p>}

      {qs.length === 0 && (
        <section className="card">
          <p style={{ marginTop: 0 }}>Encara no hi ha preguntes. Carrega les de la presentació (15 preguntes i un termòmetre a l’inici i al final) o escriu-ne de noves a sota.</p>
          <button type="button" className="btn" disabled={busy} onClick={() => void run(() => addQuestions(PRESET.map((p, i) => ({ ...p, sort: i + 1 }))))}>Carrega les preguntes de la presentació</button>
        </section>
      )}

      <ol className="dyn-list">
        {qs.map((q, i) => {
          const n = byQ(q.id).length;
          return (
            <li key={q.id} className={q.is_open ? "open" : ""}>
              <span className="dyn-n">{i + 1}</span>
              <div className="dyn-body">
                <p>{q.prompt}</p>
                <small className="muted">{q.kind === "scale" ? "Nota de l’1 al 10" : "Resposta escrita"} · {n} {n === 1 ? "resposta" : "respostes"}{q.is_open ? " · OBERTA" : ""}</small>
              </div>
              <div className="dyn-actions">
                {q.is_open
                  ? <button type="button" className="btn small secondary" disabled={busy} onClick={() => void run(() => setOpen([q.id], false))}>Tanca</button>
                  : <button type="button" className="btn small" disabled={busy} onClick={() => void openOnly(q.id)}>Obre</button>}
                <button type="button" className="btn small secondary" onClick={() => setScreen(q.id)}>Pantalla</button>
                <DeleteButton disabled={busy} onConfirm={() => void run(() => deleteQuestion(q.id))} />
              </div>
            </li>
          );
        })}
      </ol>

      <NewQuestion busy={busy} onAdd={(prompt, kind) => run(() => addQuestions([{ prompt, kind, sort: qs.length + 1 }]))} />

      {cur && (
        <Screen
          q={cur}
          index={qs.indexOf(cur)}
          total={qs.length}
          answers={byQ(cur.id)}
          busy={busy}
          onClose={() => setScreen(null)}
          onToggle={() => void (cur.is_open ? run(() => setOpen([cur.id], false)) : openOnly(cur.id))}
          onGo={(d) => {
            const next = qs[qs.indexOf(cur) + d];
            if (!next) return;
            setScreen(next.id);
            if (cur.is_open) void openOnly(next.id);
          }}
          onHide={(id) => void run(() => hideAnswer(id))}
        />
      )}
    </>
  );
}

function DeleteButton({ onConfirm, disabled }: { onConfirm: () => void; disabled: boolean }) {
  const [sure, setSure] = useState(false);
  return sure
    ? <button type="button" className="btn small danger" disabled={disabled} onClick={() => { setSure(false); onConfirm(); }} onBlur={() => setSure(false)}>Segur? Esborra</button>
    : <button type="button" className="btn small secondary" aria-label="Esborra la pregunta" onClick={() => setSure(true)}>✕</button>;
}

function NewQuestion({ busy, onAdd }: { busy: boolean; onAdd: (prompt: string, kind: Question["kind"]) => Promise<void> }) {
  const [prompt, setPrompt] = useState("");
  const [kind, setKind] = useState<Question["kind"]>("text");
  async function submit(e: FormEvent) {
    e.preventDefault();
    if (prompt.trim().length < 3) return;
    await onAdd(prompt.trim(), kind);
    setPrompt("");
  }
  return (
    <form className="card dyn-new" onSubmit={(e) => void submit(e)}>
      <h2 style={{ marginTop: 0 }}>Nova pregunta</h2>
      <label htmlFor="dyn-prompt">Pregunta</label>
      <input id="dyn-prompt" type="text" maxLength={200} value={prompt} onChange={(e) => setPrompt(e.target.value)} placeholder="Què ens fa més fortes com a equip?" />
      <label htmlFor="dyn-kind">Com responen</label>
      <select id="dyn-kind" value={kind} onChange={(e) => setKind(e.target.value as Question["kind"])}>
        <option value="text">Escrivint (fins a 3 respostes cadascuna)</option>
        <option value="scale">Amb una nota de l’1 al 10</option>
      </select>
      <button type="submit" className="btn" style={{ marginTop: 12 }} disabled={busy || prompt.trim().length < 3}>Afegeix</button>
    </form>
  );
}

/** Pantalla per projectar: la pregunta en gran i les respostes que van arribant. */
function Screen({ q, index, total, answers, busy, onClose, onToggle, onGo, onHide }: {
  q: Question; index: number; total: number; answers: Answer[]; busy: boolean;
  onClose: () => void; onToggle: () => void; onGo: (d: number) => void; onHide: (id: string) => void;
}) {
  useEffect(() => {
    const k = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
      else if (e.key === "ArrowRight") onGo(1);
      else if (e.key === "ArrowLeft") onGo(-1);
    };
    window.addEventListener("keydown", k);
    document.body.style.overflow = "hidden";
    return () => { window.removeEventListener("keydown", k); document.body.style.overflow = ""; };
  }, [onClose, onGo]);
  const st = q.kind === "scale" ? scaleStats(answers) : null;
  const max = st ? Math.max(1, ...st.bins) : 1;
  return (
    <div className="dyn-screen" role="dialog" aria-label="Pantalla de la dinàmica">
      <header>
        {/* eslint-disable-next-line @next/next/no-img-element */}
        <img src="/escut.png" alt="" width={56} height={56} />
        <span className="dyn-kick">Dinàmica d’equip · {index + 1} de {total}</span>
        <span className={`dyn-state ${q.is_open ? "on" : ""}`}>{q.is_open ? "Oberta: responeu a l’app" : "Tancada"}</span>
        <button type="button" className="dyn-x" onClick={onClose} aria-label="Tanca la pantalla">✕</button>
      </header>
      <h2>{q.prompt}</h2>
      <p className="dyn-count"><b>{answers.length}</b> {answers.length === 1 ? "resposta" : "respostes"} · anònimes</p>
      {st ? (
        <div className="dyn-scale-big">
          <div className="dyn-avg"><b>{st.avg ?? "–"}</b><span>de mitjana</span></div>
          <div className="dyn-bars">
            {st.bins.map((n, i) => (
              <div key={i} className="dyn-bar"><i style={{ height: `${(n / max) * 100}%` }}>{n > 0 && <em>{n}</em>}</i><span>{i + 1}</span></div>
            ))}
          </div>
        </div>
      ) : answers.length === 0 ? (
        <p className="dyn-wait">Esperant respostes…</p>
      ) : (
        <ul className="dyn-wall">
          {answers.map((a, i) => (
            <li key={a.id} style={{ ["--r" as string]: `${((i * 37) % 5) - 2}deg` }}>
              <p>{a.body}</p>
              <button type="button" disabled={busy} onClick={() => onHide(a.id)} aria-label="Amaga aquesta resposta">Amaga</button>
            </li>
          ))}
        </ul>
      )}
      <footer>
        <button type="button" className="btn secondary" disabled={index === 0} onClick={() => onGo(-1)}>‹ Anterior</button>
        <button type="button" className="btn" disabled={busy} onClick={onToggle}>{q.is_open ? "Tanca la pregunta" : "Obre la pregunta"}</button>
        <button type="button" className="btn secondary" disabled={index === total - 1} onClick={() => onGo(1)}>Següent ›</button>
      </footer>
    </div>
  );
}
