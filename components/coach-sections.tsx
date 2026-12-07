import type { ReactNode } from "react";

// Els apartats del staff: les rajoles de l'inici (mòbil) i el menú lateral (ordinador).
export type Section = { href: string; label: string; sub: string; icon: ReactNode; owner?: boolean };

const svg = (d: string) => (
  <svg viewBox="0 0 24 24" width="24" height="24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="2" strokeLinecap="round" strokeLinejoin="round"><path d={d} /></svg>
);
export const SECTIONS: Section[] = [
  { href: "/entrenador/convocatoria", label: "Convocatòria", sub: "Llista, onze i amistosos", icon: svg("M9 3h6l1 3h4v15H4V6h4zM9 12l2 2 4-4") },
  { href: "/entrenador/reunions", label: "Reunions", sub: "Individuals amb cada jugadora", icon: svg("M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z") },
  { href: "/entrenador/dinamica", label: "Dinàmica", sub: "Preguntes amb respostes anònimes", icon: svg("M7 8h10M7 12h6M21 15a2 2 0 0 1-2 2H7l-4 4V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2z") },
  { href: "/entrenador/assistencia", label: "Llista", sub: "Passar llista", icon: svg("M16 21v-2a4 4 0 0 0-4-4H6a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M16 11l2 2 4-4") },
  { href: "/entrenador/entreno", label: "Entreno", sub: "Els entrenos penjats", icon: svg("M9 3h6v4H9zM5 5h4M15 5h4v16H5V5M8 12h8M8 16h5") },
  { href: "/entrenador/planning", label: "Planning", sub: "La setmana i petos", icon: svg("M7 3v4M17 3v4M3 9h18M5 5h14a2 2 0 0 1 2 2v12a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V7a2 2 0 0 1 2-2z") },
  { href: "/entrenador/carrega", label: "Càrrega", sub: "ACWR i RPE", icon: svg("M3 12h4l3-8 4 16 3-8h4") },
  { href: "/entrenador/estadistiques", label: "Stats", sub: "Partits, gols i targetes", icon: svg("M4 20V10M10 20V4M16 20v-7M22 20H2") },
  { href: "/entrenador/equip", label: "Equip", sub: "Lesionades i lliga", icon: svg("M17 21v-2a4 4 0 0 0-4-4H5a4 4 0 0 0-4 4v2M9 11a4 4 0 1 0 0-8 4 4 0 0 0 0 8M23 21v-2a4 4 0 0 0-3-3.87M16 3.13a4 4 0 0 1 0 7.75") },
  { href: "/entrenador/multes", label: "Multes", sub: "Posar i cobrar", icon: svg("M18.5 6.5A7 7 0 1 0 18.5 17.5M4 10.5h10M4 13.5h10") },
  { href: "/entrenador/programacio", label: "Programacions", sub: "Sessions automàtiques", icon: svg("M21 12a9 9 0 1 1-3-6.7M21 4v5h-5") },
  { href: "/entrenador/plantilla", label: "Plantilles", sub: "Entrenos i PDF", owner: true, icon: svg("M9 3h6v4H9zM5 5h4M15 5h4v16H5V5M8 12h8M8 16h5") },
  { href: "/entrenador/analisi", label: "Anàlisi", sub: "Vídeo i talls", owner: true, icon: svg("M15 10l5-3v10l-5-3zM3 6h12v12H3z") },
  { href: "/entrenador/bigdata", label: "Big Data", sub: "La lliga en números", owner: true, icon: svg("M3 3v18h18M7 15l4-4 3 3 5-6") },
];

/** Com s'agrupen al menú lateral de l'ordinador. */
export const SECTION_GROUPS: { title: string; hrefs: string[] }[] = [
  { title: "Setmana", hrefs: ["/entrenador/convocatoria", "/entrenador/assistencia", "/entrenador/entreno", "/entrenador/planning", "/entrenador/reunions", "/entrenador/dinamica"] },
  { title: "Rendiment", hrefs: ["/entrenador/carrega", "/entrenador/estadistiques", "/entrenador/equip", "/entrenador/analisi", "/entrenador/bigdata"] },
  { title: "Gestió", hrefs: ["/entrenador/multes", "/entrenador/programacio", "/entrenador/plantilla"] },
];

export const HOME_ICON = svg("M3 11l9-8 9 8M5 10v10h5v-6h4v6h5V10");
