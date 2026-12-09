"use client";

// Versió d'ordinador del staff: barra de dalt amb desplegables i cercador amb el teclat («/» o Ctrl+K).
// Al mòbil el menú no surt (CSS) i el cercador només s'obre amb el teclat.

import Link from "next/link";
import { usePathname, useRouter } from "next/navigation";
import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { SECTION_GROUPS, SECTIONS } from "@/components/coach-sections";
import { Shirt, useDorsals } from "@/components/shirt";
import { fetchAll, supabase } from "@/lib/supabase";

const OPEN = "desk-palette";
export const openPalette = () => window.dispatchEvent(new Event(OPEN));

const isActive = (path: string, href: string) =>
  href === "/entrenador"
    ? path === "/entrenador" || path.startsWith("/entrenador/sessio") || path.startsWith("/entrenador/programacio")
    : path === href || (href === "/entrenador/equip" && path.startsWith("/entrenador/jugadora"));

const DOWN = <svg className="dn-caret" viewBox="0 0 24 24" width="14" height="14" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><path d="M6 9l6 6 6-6" /></svg>;

/** Barra de dalt de l'ordinador (com una web): Inici i els grups amb desplegables. Al mòbil no surt (CSS). */
export function SideNav({ owner, onLogout }: { owner: boolean; onLogout: () => void }) {
  const path = usePathname();
  const router = useRouter();
  const [open, setOpen] = useState<string | null>(null);
  const bar = useRef<HTMLElement>(null);
  const byHref = new Map(SECTIONS.map((s) => [s.href, s]));

  useEffect(() => {
    if (!open) return;
    const away = (e: MouseEvent) => { if (!bar.current?.contains(e.target as Node)) setOpen(null); };
    const esc = (e: KeyboardEvent) => { if (e.key === "Escape") setOpen(null); };
    document.addEventListener("mousedown", away);
    window.addEventListener("keydown", esc);
    return () => { document.removeEventListener("mousedown", away); window.removeEventListener("keydown", esc); };
  }, [open]);

  const nova = () => {
    if (path === "/entrenador") window.dispatchEvent(new Event("desk-nova"));
    else router.push("/entrenador?nova=1");
  };
  const home = isActive(path, "/entrenador");

  return (
    <header className="side-nav" ref={bar} aria-label="Menú del staff">
      <div className="dn-util">
        <span>CE Europa · Des de 1907</span>
        <span className="dn-util-r">
          <button type="button" className="sn-search" onClick={openPalette}>
            <svg viewBox="0 0 24 24" width="15" height="15" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round"><circle cx="11" cy="11" r="7" /><path d="M20 20l-3.5-3.5" /></svg>
            <span>Cercar</span>
            <kbd>/</kbd>
          </button>
          <button type="button" className="sn-out" onClick={onLogout}>Tancar sessió</button>
        </span>
      </div>
      <div className="dn-bar">
        <Link href="/entrenador" className="sn-brand" onClick={() => setOpen(null)}>
          {/* eslint-disable-next-line @next/next/no-img-element */}
          <img src="/escut.png" alt="" width={58} height={58} />
          <span><b>Juvenil C</b><small>Temporada 2026/27</small></span>
        </Link>
        <nav>
          <ul className="dn-menu">
            <li>
              <Link href="/entrenador" className={`dn-top${home ? " on" : ""}`} aria-current={home ? "page" : undefined} onClick={() => setOpen(null)}>Inici</Link>
            </li>
            {SECTION_GROUPS.map((g) => {
              const items = g.hrefs.map((h) => byHref.get(h)).filter((s): s is NonNullable<typeof s> => !!s && (!s.owner || owner));
              if (!items.length) return null;
              const on = items.some((s) => isActive(path, s.href));
              const isOpen = open === g.title;
              return (
                <li key={g.title} className={`dn-item${isOpen ? " open" : ""}`} onMouseEnter={() => setOpen(g.title)} onMouseLeave={() => setOpen((o) => (o === g.title ? null : o))}>
                  <button type="button" className={`dn-top${on ? " on" : ""}`} aria-expanded={isOpen} onClick={() => setOpen(isOpen ? null : g.title)}>
                    {g.title}{DOWN}
                  </button>
                  <div className={`dn-drop${items.length > 3 ? " two" : ""}`} hidden={!isOpen}>
                    <p className="dn-drop-t">{g.title}</p>
                    <div className="dn-grid">
                      {items.map((s) => (
                        <Link key={s.href} href={s.href} className={isActive(path, s.href) ? "on" : ""} aria-current={isActive(path, s.href) ? "page" : undefined} onClick={() => setOpen(null)}>
                          <span className="dn-ico">{s.icon}</span>
                          <span className="dn-txt"><b>{s.label}</b><small>{s.sub}</small></span>
                        </Link>
                      ))}
                    </div>
                  </div>
                </li>
              );
            })}
          </ul>
        </nav>
        <button type="button" className="dn-cta" onClick={nova}>+ Nova sessió</button>
      </div>
    </header>
  );
}

type Item = { key: string; label: string; sub: string; href: string; kind: "action" | "section" | "player"; dorsal?: number | null; gk?: boolean };

const norm = (s: string) => s.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
const typing = (t: EventTarget | null) => {
  const el = t as HTMLElement | null;
  return !!el && (el.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(el.tagName));
};

/** Cercador: apartats, jugadores (obre la Fitxa 360°) i «Nova sessió». Dreceres: «/» o Ctrl+K obren, «N» nova sessió. */
export function CommandPalette({ owner }: { owner: boolean }) {
  const router = useRouter();
  const [open, setOpen] = useState(false);
  const [q, setQ] = useState("");
  const [sel, setSel] = useState(0);
  const [players, setPlayers] = useState<{ id: string; name: string }[]>([]);
  const dorsals = useDorsals();
  const input = useRef<HTMLInputElement>(null);
  const loaded = useRef(false);

  const path = usePathname();
  const nova = useCallback(() => {
    if (path === "/entrenador") window.dispatchEvent(new Event("desk-nova"));
    else router.push("/entrenador?nova=1");
  }, [path, router]);

  useEffect(() => {
    const show = () => { setQ(""); setSel(0); setOpen(true); };
    const onKey = (e: KeyboardEvent) => {
      if ((e.key === "k" || e.key === "K") && (e.ctrlKey || e.metaKey)) { e.preventDefault(); show(); return; }
      if (e.ctrlKey || e.metaKey || e.altKey || typing(e.target)) return;
      if (e.key === "/") { e.preventDefault(); show(); }
      else if (e.key === "n" || e.key === "N") { e.preventDefault(); nova(); }
    };
    window.addEventListener(OPEN, show);
    window.addEventListener("keydown", onKey);
    return () => { window.removeEventListener(OPEN, show); window.removeEventListener("keydown", onKey); };
  }, [nova]);

  useEffect(() => {
    if (!open) return;
    input.current?.focus();
    if (loaded.current) return;
    loaded.current = true;
    const sb = supabase();
    fetchAll<{ id: string; display_name: string }>((f, t) => sb.from("profiles").select("id, display_name").eq("role", "player").order("display_name").order("id").range(f, t))
      .then((p) => setPlayers(p.map((x) => ({ id: x.id, name: x.display_name }))), () => {});
  }, [open]);

  const all: Item[] = useMemo(() => [
    { key: "nova", label: "Nova sessió avui", sub: "Drecera: N", href: "/entrenador?nova=1", kind: "action" },
    { key: "inici", label: "Inici", sub: "Avui i calendari", href: "/entrenador", kind: "section" },
    ...SECTIONS.filter((s) => !s.owner || owner).map((s): Item => ({ key: s.href, label: s.label, sub: s.sub, href: s.href, kind: "section" })),
    ...players.map((p): Item => ({ key: p.id, label: p.name, sub: "Fitxa 360°", href: `/entrenador/jugadora?id=${p.id}`, kind: "player", dorsal: dorsals.get(p.id)?.n, gk: dorsals.get(p.id)?.gk })),
  ], [owner, players, dorsals]);
  const nq = norm(q.trim());
  const list = (nq ? all.filter((i) => norm(i.label).includes(nq) || (i.dorsal != null && String(i.dorsal) === nq)) : all.filter((i) => i.kind !== "player")).slice(0, 9);
  const cur = Math.min(sel, Math.max(0, list.length - 1));

  function go(i: Item | undefined) {
    if (!i) return;
    setOpen(false);
    if (i.key === "nova") nova();
    else router.push(i.href);
  }

  if (!open) return null;
  return (
    <div className="pal-back" onClick={() => setOpen(false)}>
      <div className="pal" role="dialog" aria-label="Cercar" onClick={(e) => e.stopPropagation()}>
        <input
          ref={input}
          type="text"
          value={q}
          placeholder="Busca una jugadora, un apartat o una acció…"
          aria-label="Cercar"
          onChange={(e) => { setQ(e.target.value); setSel(0); }}
          onKeyDown={(e) => {
            if (e.key === "Escape") setOpen(false);
            else if (e.key === "ArrowDown") { e.preventDefault(); setSel((cur + 1) % Math.max(1, list.length)); }
            else if (e.key === "ArrowUp") { e.preventDefault(); setSel((cur - 1 + list.length) % Math.max(1, list.length)); }
            else if (e.key === "Enter") { e.preventDefault(); go(list[cur]); }
          }}
        />
        <ul>
          {list.length === 0 && <li className="pal-none">No hi ha res amb «{q}».</li>}
          {list.map((i, k) => (
            <li key={i.key}>
              <button type="button" className={k === cur ? "on" : ""} onMouseEnter={() => setSel(k)} onClick={() => go(i)}>
                <span className={`pal-ico ${i.kind}`}>{i.kind === "player" ? <Shirt n={i.dorsal ?? undefined} gk={i.gk} size={26} /> : i.kind === "action" ? "+" : "›"}</span>
                <b>{i.label}</b>
                <small>{i.sub}</small>
              </button>
            </li>
          ))}
        </ul>
        <p className="pal-help"><kbd>↑</kbd><kbd>↓</kbd> moure · <kbd>Enter</kbd> obrir · <kbd>Esc</kbd> tancar · <kbd>N</kbd> nova sessió</p>
      </div>
    </div>
  );
}
