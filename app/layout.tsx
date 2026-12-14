import { AppServiceWorker, OfflineBanner, PullToRefresh } from "@/components/app-chrome";
import { CompactTitle, HapticTouches, HideNavOnScroll, ShakeCrests, SwipeNav, UndoToast } from "@/components/feel";
import { LivePill } from "@/components/live-pill";
import { XmasSnow } from "@/components/season";
import type { Metadata, Viewport } from "next";
import { Anton, Poppins } from "next/font/google";
import "./globals.css";
import { escapulada, kitFont } from "@/lib/fonts";
import { CREST_PATH } from "@/lib/crest-path";

// Tipografia com la de ceeuropa.cat: títols estrets en majúscules i text en Poppins.
const display = Anton({ weight: "400", subsets: ["latin", "latin-ext"], variable: "--font-display", display: "swap" });
const body = Poppins({ weight: ["400", "500", "600", "700"], subsets: ["latin", "latin-ext"], variable: "--font-body", display: "swap" });

export const metadata: Metadata = {
  title: "Juvenil C 2026/2027 · CE Europa",
  description: "Juvenil C 2026/2027 del CE Europa: wellness, RPE, calendari, multes i estadístiques",
  robots: { index: false, follow: false },
  // Targeta quan s'envia l'enllaç (WhatsApp…): escut, nom i la foto de la grada (app/opengraph-image.jpg)
  metadataBase: new URL("https://wellness-europa.vercel.app"),
  openGraph: {
    title: "Juvenil C · CE Europa",
    description: "L’app de l’equip: wellness, entrenaments, convocatòries i partits.",
    siteName: "Juvenil C · CE Europa",
    locale: "ca_ES",
    type: "website",
  },
  // A l'iPhone, l'app afegida a la pantalla d'inici s'obre a pantalla completa (necessari per als avisos).
  // «black-translucent»: la zona de l'hora és transparent (la foto de l'entrada i la barra blava hi arriben; l'hora surt en blanc).
  // L'iPhone ho llegeix quan s'afegeix l'app a la pantalla d'inici.
  appleWebApp: { capable: true, title: "Juvenil C", statusBarStyle: "black-translucent" },
};

export const viewport: Viewport = {
  themeColor: "#0a2ea0",
  width: "device-width",
  initialScale: 1,
  viewportFit: "cover", // a l'iPhone, de vora a vora: l'entrada ocupa tota la pantalla (la barra de dalt baixa el contingut, veure --top-safe)
};

export default function RootLayout({ children }: LayoutProps<"/">) {
  return (
    <html lang="ca" suppressHydrationWarning className={`${escapulada.variable} ${kitFont.variable} ${display.variable} ${body.variable}`}>
      <body>
        {/* Entrada: l'escut apareix i s'esvaeix (només CSS; no bloqueja res i no surt si es demana menys moviment). */}
        <link rel="preload" as="image" href="/fons-grada.webp" type="image/webp" />
        <div className="splash" aria-hidden="true">
          {/* L'escut es dibuixa: el contorn daurat es traça, s'omple de baix a dalt i hi passa un reflex de llum */}
          <div className="sp-crest" data-fill="diag">
            <svg className="sp-outline" viewBox="0 0 192 192" aria-hidden="true"><path pathLength={1} d={CREST_PATH} /></svg>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/escut.png" alt="" width={112} height={112} />
            <i className="sp-shine" />
            {/* Per Nadal, un barret a l'escut (només surt si l'html porta data-xmas) */}
            <svg className="sp-hat" viewBox="0 0 80 64" aria-hidden="true">
              <defs>
                <linearGradient id="hat-red" x1="0" y1="0" x2="1" y2="1">
                  <stop offset="0" stopColor="#e8414b" /><stop offset=".55" stopColor="#c41a27" /><stop offset="1" stopColor="#7d0d16" />
                </linearGradient>
                <radialGradient id="hat-fur" cx=".4" cy=".35" r=".75">
                  <stop offset="0" stopColor="#ffffff" /><stop offset=".7" stopColor="#f1f3f7" /><stop offset="1" stopColor="#c9cfdb" />
                </radialGradient>
              </defs>
              <path d="M10 48 C 14 26, 30 6, 54 8 C 66 9, 72 18, 70 30 C 66 24, 58 22, 52 27 C 56 34, 60 42, 62 48 Z" fill="url(#hat-red)" />
              <path d="M24 46 C 28 30, 40 16, 56 12" fill="none" stroke="#ff8a8f" strokeOpacity=".35" strokeWidth="3" strokeLinecap="round" />
              <path d="M52 27 C 56 34, 60 42, 62 48 L 54 48 C 52 40, 50 33, 52 27 Z" fill="#5e0a10" opacity=".35" />
              {[6, 13, 20, 27, 34, 41, 48, 55, 62].map((x, k) => <circle key={x} cx={x + 3} cy={49 + (k % 2 ? 1.5 : -1)} r={6.2} fill="url(#hat-fur)" />)}
              {[[66, 30], [72, 33], [69, 37], [64, 35], [70, 28]].map(([x, y]) => <circle key={`${x}-${y}`} cx={x} cy={y} r={4.2} fill="url(#hat-fur)" />)}
            </svg>
          </div>
          <b id="splash-hello" suppressHydrationWarning>Juvenil C</b>
          <span>CE Europa</span>
          {/* Dia de partit (amagat la resta de dies; ho omple el guió de sota) */}
          <div className="sp-match">
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img src="/escut.png" alt="" width={64} height={64} />
            <i>VS</i>
            {/* eslint-disable-next-line @next/next/no-img-element */}
            <img id="sp-rival" alt="" width={64} height={64} suppressHydrationWarning />
          </div>
          <span className="sp-today" id="sp-today" suppressHydrationWarning>Avui partit</span>
        </div>
        {/* Si ja havia entrat abans, la saluda pel nom (es llegeix del mateix mòbil abans de pintar). */}
        <script
          dangerouslySetInnerHTML={{
            __html:
              // Si s'acaba d'actualitzar estirant cap avall, no torna a sortir l'entrada
              // Per Nadal (8/12 a 6/1): barret a l'escut i neu a l'entrada
              "try{var xd=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(new Date()).slice(5);if(xd>='12-08'||xd<='01-06')document.documentElement.setAttribute('data-xmas','')}catch(e){}" +
              "try{if(sessionStorage.getItem('skip-splash')){sessionStorage.removeItem('skip-splash');document.documentElement.setAttribute('data-nosplash','')}}catch(e){}" +
              "try{var n=localStorage.getItem('splash-name'),h=document.getElementById('splash-hello');if(n&&h){var t=new Intl.DateTimeFormat('en-GB',{timeZone:'Europe/Madrid',hour:'2-digit',hourCycle:'h23'}).format(new Date());h.textContent=(t>='06'&&t<'13'?'Bon dia':t>='13'&&t<'20'?'Bona tarda':'Bona nit')+', '+n+'!';h.className='named'}}catch(e){}" +
              // El dia de partit: els dos escuts i «Avui partit · hora» (guardat per l'app a SplashMatchSaver)
              "try{var m=JSON.parse(localStorage.getItem('splash-match')||'null'),d=new Intl.DateTimeFormat('en-CA',{timeZone:'Europe/Madrid'}).format(new Date());if(m&&m.d===d){var r=document.getElementById('sp-rival'),t=document.getElementById('sp-today');if(r&&typeof m.c==='string'&&m.c.indexOf('/api/fcf/crest?')===0)r.src=m.c;if(t)t.textContent='Avui partit'+(m.t?' · '+m.t+' h':'');document.documentElement.setAttribute('data-matchday',m.h===false?'away':'home')}}catch(e){}" +
              // A l'iPhone, la franja de l'hora pren el color de l'app (blau): mentre dura l'entrada, el de dalt de la foto
              "try{var tc=document.querySelector('meta[name=theme-color]');if(tc&&!document.documentElement.hasAttribute('data-nosplash')&&!matchMedia('(prefers-reduced-motion: reduce)').matches){var tc0=tc.getAttribute('content');tc.setAttribute('content','#5f6b89');setTimeout(function(){tc.setAttribute('content',tc0)},5400)}}catch(e){}",
          }}
        />
        {children}
        <PullToRefresh />
        <AppServiceWorker />
        <OfflineBanner />
        <HapticTouches />
        <HideNavOnScroll />
        <SwipeNav />
        <LivePill />
        <ShakeCrests />
        <CompactTitle />
        <UndoToast />
        <XmasSnow />
      </body>
    </html>
  );
}
