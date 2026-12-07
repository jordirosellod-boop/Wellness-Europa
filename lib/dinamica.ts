// Dinàmica d'equip: el staff obre preguntes i les jugadores responen des de l'app sense nom.
// La base de dades no guarda qui ha escrit cada resposta (ni quan): vegeu team_answer a schema.sql.

import { fetchAll, supabase } from "@/lib/supabase";

export type Question = { id: string; prompt: string; kind: "text" | "scale"; sort: number; is_open: boolean };
export type Answer = { id: string; question_id: string; body: string | null; score: number | null };

export const MAX_TEXT = 3;
export const MAX_LEN = 280;

/** Les preguntes de la presentació «Dinàmica d’equip», amb un termòmetre a l’inici i al final. */
export const PRESET: { prompt: string; kind: Question["kind"] }[] = [
  { prompt: "Termòmetre: de l’1 al 10, com de juntes estem com a equip?", kind: "scale" },
  { prompt: "Què fa cada setmana un equip que guanya la lliga, i que nosaltres encara no fem?", kind: "text" },
  { prompt: "Si guanyar la lliga fos un camí de 10 passos, en quin pas som ara? Per què?", kind: "text" },
  { prompt: "Quin compromís pot fer cadascuna als entrenaments, a partir de dilluns?", kind: "text" },
  { prompt: "Quan us heu sentit fora del grup, o heu vist algú que ho estava? Què va passar?", kind: "text" },
  { prompt: "On es formen més els grupets: vestidor, abans dels partits, després dels partits?", kind: "text" },
  { prompt: "Què podem fer perquè ningú es quedi fora, dins i fora del camp?", kind: "text" },
  { prompt: "Com ens adonem que ens estem relaxant en un partit? Quins senyals hi ha?", kind: "text" },
  { prompt: "Què ens diem entre nosaltres quan passa? Qui ho diu, i com?", kind: "text" },
  { prompt: "Quin objectiu propi ens podem posar quan el rival és «fàcil»?", kind: "text" },
  { prompt: "Quan us sentiu més segures al camp? I què us fa perdre la confiança?", kind: "text" },
  { prompt: "Què us diu una companya que us ajuda de debò després d’un error?", kind: "text" },
  { prompt: "Què farem com a equip per donar confiança a qui ho necessita?", kind: "text" },
  { prompt: "Què feu el dia del partit? Què us ajuda i què us distreu?", kind: "text" },
  { prompt: "Com ha de ser el vestidor l’última mitja hora: música, mòbil, silenci, xerrada?", kind: "text" },
  { prompt: "Quina rutina d’equip farem abans de cada partit, i qui la lidera?", kind: "text" },
  { prompt: "Termòmetre final: i ara, de l’1 al 10, com de juntes estem?", kind: "scale" },
];

const Q_COLS = "id, prompt, kind, sort, is_open";

export async function fetchQuestions(): Promise<Question[]> {
  const sb = supabase();
  return fetchAll<Question>((f, t) => sb.from("team_questions").select(Q_COLS).order("sort").order("created_at").order("id").range(f, t));
}

export async function fetchAnswers(): Promise<Answer[]> {
  const sb = supabase();
  return fetchAll<Answer>((f, t) => sb.from("team_answers").select("id, question_id, body, score").order("id").range(f, t));
}

/** Quantes respostes ha enviat la jugadora a cada pregunta (només ho veu ella). */
export async function fetchMyCounts(): Promise<Map<string, number>> {
  const { data, error } = await supabase().from("team_answer_marks").select("question_id, n").range(0, 999);
  if (error) throw new Error(error.message);
  return new Map((data ?? []).map((r: { question_id: string; n: number }) => [r.question_id, r.n]));
}

export async function sendAnswer(questionId: string, body: string | null, score: number | null): Promise<void> {
  const { error } = await supabase().rpc("team_answer", { p_question: questionId, p_body: body, p_score: score });
  if (error) throw new Error(error.message);
}

export async function addQuestions(list: { prompt: string; kind: Question["kind"]; sort: number }[]): Promise<void> {
  const { error } = await supabase().from("team_questions").insert(list);
  if (error) throw new Error(error.message);
}

export async function setOpen(ids: string[], open: boolean): Promise<void> {
  if (!ids.length) return;
  const { error } = await supabase().from("team_questions").update({ is_open: open }).in("id", ids);
  if (error) throw new Error(error.message);
}

export async function deleteQuestion(id: string): Promise<void> {
  const { error } = await supabase().from("team_questions").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

export async function hideAnswer(id: string): Promise<void> {
  const { error } = await supabase().from("team_answers").delete().eq("id", id);
  if (error) throw new Error(error.message);
}

/** Mitjana i repartiment de les notes (1–10). */
export function scaleStats(list: Answer[]): { avg: number | null; bins: number[] } {
  const bins = Array.from({ length: 10 }, () => 0);
  let sum = 0, n = 0;
  for (const a of list) if (a.score != null) { bins[a.score - 1]++; sum += a.score; n++; }
  return { avg: n ? Math.round((sum / n) * 10) / 10 : null, bins };
}
