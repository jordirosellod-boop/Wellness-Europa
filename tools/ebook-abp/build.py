import html, json, os
# Ús: python3 -I build.py <carpeta>  (la carpeta té data.json, img/, escut.png i Escapulada.ttf)
import sys
D = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")

# Totes les dades (jugades, senyals, rols, responsabilitats) són a data.json, al costat de les imatges.
_d = json.load(open(os.path.join(D, "data.json"), encoding="utf-8"))
PLAYS = [(p["cat"], p["name"], p.get("signal"), p["img"]) for p in _d["plays"]]
CAT = {k: (v["label"], v["code"], "", "") for k, v in _d["categories"].items()}
SECTS = [(tuple(x["cats"]), x["title"], x["em"], x["big"]) for x in _d["sections"]]
DEF = tuple(_d["defensive_cats"])
POS = _d["positions"]
MEAN = _d["position_meaning"]
SEQ = {}
for _k, _p in enumerate(PLAYS, 1):
    SEQ[_k] = sum(1 for q in PLAYS[:_k] if q[0] == _p[0])
def label(k): return CAT[PLAYS[k-1][0]][0] if PLAYS[k-1][0] in DEF else f"{CAT[PLAYS[k-1][0]][0]} {SEQ[k]}"
def code(k): return CAT[PLAYS[k-1][0]][1] if PLAYS[k-1][0] in DEF else f"{CAT[PLAYS[k-1][0]][1]}{SEQ[k]}"
RESP = [tuple(x) for x in _d["responsibilities"]]
RESP_OF = _d["responsibility_of_position"]
BARRERA = _d["barrier"]
def resp_html(cls=""):
    rows = "".join(f'<tr><td class="c">{e(a)}</td><td class="n">{e(b.upper())}</td></tr>' for a, b in RESP)
    bar = "".join(f'<li><span>{i}</span>{e(n.upper())}</li>' for i, n in enumerate(BARRERA, 1))
    return (f'<div class="resp {cls}"><div><div class="k">RESPONSABILITATS · REFERÈNCIES</div><table class="sig">{rows}</table></div>'
            f'<div><div class="k">BARRERA · ORDRE A LES FALTES DIRECTES</div><ol class="barrera">{bar}</ol></div></div>')
def pos_html(k):
    cat = PLAYS[k-1][0]
    rows = "".join(f'<li><b>{e(p)}</b><span>{e(MEAN.get(p, ""))}{f"<em>{e(RESP_OF[p])}</em>" if p in RESP_OF else ""}</span></li>' for p in POS[cat])
    return f'<div class="pos"><div class="k">POSICIONS</div><ul>{rows}</ul></div>'
def box(k):
    sig = PLAYS[k-1][2]
    if sig is None: return pos_html(k)
    return f'<div class="signal"><div class="hand" aria-hidden="true">✋</div><div><div class="k">SENYAL</div><b>{e(sig.upper())}</b></div></div>'
ROLES = [(r["name"], r["icon"], r["what"], r["players"]) for r in _d["roles"]]
def ns_of(x):
    return sorted({int(n) for n in (x.get("ns") if isinstance(x.get("ns"), list) else ([x["n"]] if x.get("n") is not None else []))})
def digits(n):
    return "".join(f'<img src="img/xifra-{c}.png" alt="">' for c in str(n) if c.isdigit())
def tasks(k):
    sq = {x.get("n"): x.get("name", "") for x in _d.get("squad") or []}
    ts = sorted([x for x in _d["plays"][k-1].get("dorsals") or [] if str(x.get("task", "")).strip() and ns_of(x)], key=lambda x: ns_of(x)[0])
    if not ts: return ""
    li = []
    for x in ts:
        ns = ns_of(x)
        nums = '<i class="sep">/</i>'.join(digits(n) for n in ns)
        names = " / ".join(e(str(sq.get(n) or n).upper()) for n in ns) if any(sq.get(n) for n in ns) else ""
        li.append(f'<li><span class="tn">{nums}</span><span>{f"<b>{names}</b> " if names else ""}{e(x["task"])}</span></li>')
    return f'<div class="tasks"><div class="k">QUI FA QUÈ</div><ul>{"".join(li)}</ul></div>'
def dors(k):
    # Dorsals posats al dibuix, amb les xifres del document de dorsals del club (img/xifra-N.png).
    out = []
    for x in _d["plays"][k-1].get("dorsals") or []:
        ns = ns_of(x)
        if not ns: continue
        cls = " n3" if len(ns) > 2 else " n2" if len(ns) > 1 else ""
        ds = '<i class="sep">/</i>'.join(digits(n) for n in ns)
        out.append(f'<span class="dn{cls}" style="left:{float(x["x"])}%;top:{float(x["y"])}%">{ds}</span>')
    return "".join(out)
e = html.escape

PATTERN = ("url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='28' height='16'%3E%3Cpath d='M0 3 L7 9 L14 3 L21 9 L28 3' "
           "fill='none' stroke='%232b5bd0' stroke-opacity='.55' stroke-width='2.2'/%3E%3C/svg%3E\")")

BASE_CSS = """
@font-face { font-family: Esc; src: url(Escapulada.ttf) format("truetype"); font-display: block; }
:root { --navy: #061847; --navy2: #0b2a6e; --royal: #0a2ea0; --gold: #d9b25a; --goldl: #f6d77a; --ice: #eef3fb; --ink: #0b1846; --green: #87af35; --muted: #5a6690;
  --display: Esc, Impact, "Arial Narrow", sans-serif; --body: "Helvetica Neue", Arial, system-ui, sans-serif; --pattern: %s; }
""" % PATTERN

def roles_html(cls=""):
    out = []
    for name, icon, what, people in ROLES:
        out.append(f'<div class="role {cls}"><div class="role-h"><span class="role-i" aria-hidden="true">{icon}</span><b>{e(name.upper())}</b></div>'
                   f'<p>{e(what)}</p><div class="names">' + "".join(f"<span>{e(p.upper())}</span>" for p in people) + "</div></div>")
    return "".join(out)

def signals_rows(link=False):
    rows = []
    for i, (s, n, sig, _img) in enumerate(PLAYS, 1):
        if sig is None: continue
        name = f'<a href="#jugada-{i}" data-go="jugada-{i}">{e(n.upper())}</a>' if link else e(n.upper())
        rows.append(f'<tr><td class="c">{code(i)}</td><td class="n">{name}</td><td class="s">{e(sig)}</td></tr>')
    return "".join(rows)

LEGEND = """
<div class="legend">
  <div><svg viewBox="0 0 60 16" aria-hidden="true"><path d="M2 8 H50" stroke="#fff" stroke-width="3"/><path d="M44 3 L52 8 L44 13" fill="none" stroke="#fff" stroke-width="3"/></svg><span><b>PILOTA</b> Línia blanca contínua: el camí de la pilota.</span></div>
  <div><svg viewBox="0 0 60 16" aria-hidden="true"><path d="M2 8 H50" stroke="#0b1846" stroke-width="3" stroke-dasharray="3 3"/><path d="M44 3 L52 8 L44 13" fill="none" stroke="#0b1846" stroke-width="3"/></svg><span><b>MOVIMENT</b> Línia de punts blau marí: on corre la jugadora.</span></div>
  <div><svg viewBox="0 0 60 30" aria-hidden="true"><circle cx="30" cy="15" r="12" fill="#fff" stroke="#0b1846" stroke-width="2"/><path d="M24 4 L30 10 L36 4" fill="none" stroke="#0b1846" stroke-width="3"/></svg><span><b>JUGADORA</b> Cada cercle és una de nosaltres.</span></div>
</div>"""

# ---------------- LLIBRE (PDF A5) ----------------
def book():
    css = BASE_CSS + """
@page { size: 148mm 210mm; margin: 0; }
* { box-sizing: border-box; margin: 0; padding: 0; }
html, body { background: #fff; color: var(--ink); font-family: var(--body); -webkit-print-color-adjust: exact; print-color-adjust: exact; }
.pg { width: 148mm; height: 210mm; position: relative; overflow: hidden; page-break-after: always; break-after: page; }
.pg:last-child { page-break-after: auto; }
.pad { position: absolute; inset: 14mm 12mm 18mm; }
h2 { font-family: var(--display); font-weight: 400; color: var(--navy); font-size: 30pt; line-height: .95; letter-spacing: .01em; }
h2 em { font-style: normal; color: var(--royal); }
.k { font-family: var(--display); letter-spacing: .25em; color: var(--gold); font-size: 9pt; }
.band { position: absolute; left: 0; right: 0; bottom: 0; height: 13mm; background: var(--navy) var(--pattern); display: flex; align-items: center; justify-content: space-between; padding: 0 9mm; color: #fff; }
.band img { height: 8mm; }
.band .brand { display: flex; align-items: center; gap: 2.5mm; font-family: var(--display); font-size: 9pt; line-height: 1; letter-spacing: .04em; }
.band .num { font-family: var(--display); font-size: 12pt; color: var(--goldl); }
.goldline { height: 1.2mm; background: linear-gradient(90deg, var(--gold), var(--goldl), var(--gold)); }
/* Coberta */
.cover { background: radial-gradient(120% 70% at 70% 10%, #12307a, #061847 60%, #030a24); color: #fff; }
.cover::before { content: ""; position: absolute; inset: 0; background: var(--pattern); opacity: .35; }
.cover .v { position: absolute; left: -10mm; right: -10mm; top: -20mm; height: 120mm; background: linear-gradient(#fff, #fff) ; clip-path: polygon(0 0, 18% 0, 50% 72%, 82% 0, 100% 0, 100% 0, 50% 100%, 0 0); opacity: .06; }
.cover .crest { position: absolute; left: 50%; top: 30mm; width: 52mm; margin-left: -26mm; filter: drop-shadow(0 6mm 8mm rgba(0,0,0,.5)); }
.cover .t { position: absolute; left: 0; right: 0; top: 92mm; text-align: center; }
.cover .t .k { font-size: 10pt; }
.cover h1 { font-family: var(--display); font-weight: 400; font-size: 56pt; line-height: .88; margin-top: 3mm; }
.cover h1 em { font-style: normal; color: var(--goldl); }
.cover .sub { font-family: var(--display); letter-spacing: .12em; font-size: 11pt; margin-top: 6mm; color: #d8e1ff; }
.cover .foot { position: absolute; left: 0; right: 0; bottom: 16mm; text-align: center; font-family: var(--display); letter-spacing: .3em; font-size: 9pt; color: var(--goldl); }
.cover .goldline { position: absolute; left: 0; right: 0; top: 0; }
/* Pàgines de text */
.intro p { font-size: 10pt; line-height: 1.5; color: #2a3558; margin-top: 4mm; }
.legend { display: grid; gap: 3mm; margin-top: 6mm; }
.legend > div { display: grid; grid-template-columns: 16mm 1fr; gap: 3mm; align-items: center; background: var(--green); border-radius: 3mm; padding: 2.5mm 3mm; color: #fff; font-size: 9pt; }
.legend svg { width: 16mm; height: 6mm; }
.legend b { font-family: var(--display); font-weight: 400; letter-spacing: .06em; font-size: 10pt; margin-right: 1.5mm; }
.roles { display: grid; grid-template-columns: 1fr 1fr; gap: 3.5mm; margin-top: 6mm; }
.role { background: var(--ice); border-radius: 3mm; padding: 3mm; border-top: 1.2mm solid var(--royal); }
.role-h { display: flex; align-items: center; gap: 2mm; }
.role-h b { font-family: var(--display); font-weight: 400; font-size: 13pt; color: var(--navy); letter-spacing: .02em; }
.role-i { font-size: 11pt; }
.role p { font-size: 7.6pt; color: var(--muted); margin-top: 1mm; line-height: 1.3; }
.names { display: flex; flex-wrap: wrap; gap: 1.4mm; margin-top: 2mm; }
.names span { font-family: var(--display); font-size: 10pt; letter-spacing: .04em; background: var(--navy); color: #fff; border-radius: 5mm; padding: .6mm 2.4mm .2mm; }
table.sig { width: 100%; border-collapse: collapse; margin-top: 6mm; }
table.sig td { padding: 2.6mm 2mm; border-bottom: .3mm solid #d9e0ef; font-size: 10pt; }
table.sig tr:nth-child(odd) td { background: var(--ice); }
table.sig .c { font-family: var(--display); color: var(--gold); width: 10mm; font-size: 11pt; }
table.sig .n { font-family: var(--display); font-size: 14pt; color: var(--navy); letter-spacing: .02em; }
table.sig .s { text-align: right; color: #2a3558; }
/* Separador de secció */
.sect { background: var(--navy); color: #fff; }
.sect::before { content: ""; position: absolute; inset: 0; background: var(--pattern); opacity: .5; }
.sect .big { position: absolute; right: -6mm; bottom: 8mm; font-family: var(--display); font-size: 200pt; line-height: .8; color: rgba(255,255,255,.07); }
.sect .t { position: absolute; left: 12mm; top: 60mm; }
.sect h2 { color: #fff; font-size: 44pt; }
.sect h2 em { color: var(--goldl); }
.sect ul { list-style: none; margin-top: 8mm; display: grid; gap: 2.5mm; }
.sect li { font-family: var(--display); font-size: 16pt; letter-spacing: .03em; display: flex; gap: 3mm; align-items: baseline; }
.sect li span { color: var(--goldl); font-size: 11pt; }
/* Jugada */
.play .head { display: flex; justify-content: space-between; align-items: flex-end; }
.play .head .num { font-family: var(--display); font-size: 40pt; line-height: .8; color: var(--ice); -webkit-text-stroke: .5mm var(--navy); }
.play h2 { font-size: 34pt; margin-top: 1mm; }
.play .dia { margin-top: 5mm; border-radius: 3mm; overflow: hidden; box-shadow: 0 2mm 5mm rgba(6,24,71,.25); border: .8mm solid var(--navy); }
.play .dia img { display: block; width: 100%; }
/* dorsals al dibuix (xifres del document de dorsals del club) */
.dia { position: relative; container-type: inline-size; }
.dn { position: absolute; transform: translate(-50%, -46%); display: flex; gap: .12cqw; height: 2.9cqw; pointer-events: none; }
.dn img { height: 100%; width: auto; display: block; }
.dn.n2 { height: 2.2cqw; } .dn.n3 { height: 1.7cqw; }
.dn .sep, .tn .sep { font-family: var(--display); font-style: normal; color: #d6121e; line-height: 1; display: flex; align-items: center; padding: 0 .1em; }
.dn .sep { font-size: 2.2cqw; } .dn.n3 .sep { font-size: 1.7cqw; }

.signal { margin-top: 5mm; display: grid; grid-template-columns: auto 1fr; gap: 4mm; align-items: center; background: var(--navy); color: #fff; border-radius: 3mm; padding: 3.5mm 4mm; }
.signal .k { font-size: 8.5pt; }
.signal b { font-family: var(--display); font-weight: 400; font-size: 20pt; color: var(--goldl); letter-spacing: .02em; display: block; line-height: 1; margin-top: 1mm; }
.signal .hand { width: 13mm; height: 13mm; border-radius: 50%; background: var(--goldl); display: grid; place-items: center; font-size: 16pt; }
.pos { margin-top: 4mm; background: var(--navy); color: #fff; border-radius: 3mm; padding: 3mm 4mm; }
.pos ul { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 1.6mm 4mm; margin-top: 1.5mm; }
.pos li { display: flex; gap: 2mm; align-items: baseline; font-size: 8pt; color: #d8e1ff; }
.pos li b { font-family: var(--display); font-weight: 400; font-size: 11pt; color: var(--goldl); min-width: 17mm; letter-spacing: .03em; }
.pos li em { display: block; font-style: normal; font-family: var(--display); color: #fff; font-size: 9.5pt; letter-spacing: .03em; }
.resp { display: grid; gap: 5mm; margin-top: 4mm; }
.resp table.sig td { padding: 1.8mm 2mm; }
.pos + .notes { display: none; }
.tasks { margin-top: 3mm; }
.tasks ul { list-style: none; display: grid; grid-template-columns: 1fr 1fr; gap: 1.4mm 4mm; margin-top: 1.5mm; }
.tasks li { display: flex; gap: 2mm; align-items: center; font-size: 8pt; color: #2a3558; }
.tasks .tn { display: flex; gap: .3mm; height: 4.2mm; flex: none; min-width: 6mm; }
.tasks .tn img { height: 100%; width: auto; }
.tasks b { font-family: var(--display); font-weight: 400; font-size: 9.5pt; color: var(--navy); }
.tasks + .notes i:nth-child(n+4) { display: none; }
.resp table.sig { margin-top: 2mm; }
.resp table.sig .c { width: 30mm; font-size: 12pt; }
ol.barrera { list-style: none; margin-top: 2mm; display: grid; gap: 1.5mm; }
ol.barrera li { display: flex; gap: 3mm; align-items: center; font-family: var(--display); font-size: 12pt; color: var(--navy); background: var(--ice); border-radius: 2mm; padding: 1.3mm 3mm; }
ol.barrera li span { width: 7mm; height: 7mm; border-radius: 50%; background: var(--navy); color: var(--goldl); display: grid; place-items: center; font-size: 11pt; }
.notes { margin-top: 5mm; }
.notes .k { color: var(--muted); letter-spacing: .2em; }
.notes i { display: block; height: 7.5mm; border-bottom: .3mm dashed #b9c4de; }
.back { background: var(--navy); color: #fff; }
.back::before { content: ""; position: absolute; inset: 0; background: var(--pattern); opacity: .4; }
.back .c { position: absolute; inset: 0; display: grid; place-content: center; justify-items: center; text-align: center; gap: 5mm; }
.back img { width: 34mm; }
.back p { font-family: var(--display); font-size: 22pt; line-height: 1; }
.back p em { font-style: normal; color: var(--goldl); }
.back small { font-family: var(--display); letter-spacing: .3em; font-size: 8pt; color: #c9d5ff; }
"""
    pages = []
    pn = [0]
    def band():
        pn[0] += 1
        return f'<div class="band"><span class="brand"><img src="escut.png" alt="">CLUB ESPORTIU<br>EUROPA</span><span class="num">{pn[0]}</span></div>'
    pages.append("""<section class="pg cover"><div class="goldline"></div><div class="v"></div><img class="crest" src="escut.png" alt="">
      <div class="t"><div class="k">FUTBOL FEMENÍ · 2a RFEF</div><h1>LLIBRE<br><em>D'ABP</em></h1><div class="sub">ACCIONS A PILOTA ATURADA · 2026/27</div></div>
      <div class="foot">CE EUROPA</div></section>""")
    pn[0] += 1
    pages.append(f"""<section class="pg"><div class="pad intro"><div class="k">ABANS DE COMENÇAR</div><h2>COM LLEGIR<br><em>ELS DIBUIXOS</em></h2>
      <p>Aquí tens totes les nostres jugades d'ABP: còrners i faltes laterals en atac, i com ens col·loquem en defensa. Cada jugada té un nom i una senyal: quan la llançadora la fa, totes sabem què toca. Mira el dibuix, aprèn-te la senyal i escriu a les notes el que t'expliqui el cos tècnic.</p>
      {LEGEND}
      <p>Atacar o defensar a pilota aturada és un moment on tot l'equip ha de pensar igual. Si cadascuna fa la seva feina, la pilota acaba dins.</p></div>{band()}</section>""")
    pages.append(f"""<section class="pg"><div class="pad"><div class="k">QUI FA QUÈ</div><h2>ELS NOSTRES<br><em>ROLS</em></h2>
      <div class="roles">{roles_html()}</div></div>{band()}</section>""")
    pages.append(f"""<section class="pg"><div class="pad"><div class="k">LA CHULETA</div><h2>TOTES LES<br><em>SENYALS</em></h2>
      <table class="sig">{signals_rows()}</table></div>{band()}</section>""")
    i = 0
    for si, (cats, t1, t2, big) in enumerate(SECTS, 1):
        plays = [(k, p) for k, p in enumerate(PLAYS, 1) if p[0] in cats]
        lis = "".join(f"<li><span>{code(k)}</span>{e(p[1].upper())}</li>" for k, p in plays)
        pages.append(f"""<section class="pg sect"><div class="big">{big}</div><div class="t"><div class="k">SECCIÓ {si}</div><h2>{t1}<br><em>{t2}</em></h2><ul>{lis}</ul></div>{band()}</section>""")
        if "D" in cats:
            pages.append(f"""<section class="pg"><div class="pad"><div class="k">ABP DEFENSIVA</div><h2>QUI DEFENSA<br><em>CADA ZONA</em></h2>{resp_html()}</div>{band()}</section>""")
        for k, (ss, n, sig, img) in plays:
            pages.append(f"""<section class="pg play"><div class="pad"><div class="head"><div><div class="k">{label(k)}</div><h2>{e(n.upper())}</h2></div><div class="num">{code(k)}</div></div>
              <div class="dia"><img src="{img if img.startswith('data:') else 'img/' + img}" alt="Dibuix de la jugada {e(n)}"></div>
              {box(k)}
              <div class="notes"><div class="k">NOTES</div><i></i><i></i><i></i><i></i></div></div>{band()}</section>""")
    pages.append("""<section class="pg back"><div class="c"><img src="escut.png" alt=""><p>JUNTES,<br><em>A PILOTA ATURADA</em></p><small>CE EUROPA · 2026/27 · DOCUMENT INTERN</small></div></section>""")
    doc = f'<!doctype html><html lang="ca"><head><meta charset="utf-8"><title>Llibre d\'ABP</title><style>{css}</style></head><body>{"".join(pages)}</body></html>'
    open(os.path.join(D, "llibre.html"), "w").write(doc)

# ---------------- E-BOOK (artifact) ----------------
def ebook():
    css = BASE_CSS + """
:root { color-scheme: dark; }
* { box-sizing: border-box; }
html, body { height: 100%; }
body { margin: 0; background: #030a24; color: #fff; font-family: var(--body); overflow: hidden; }
.book { height: 100%; display: flex; overflow-x: auto; overflow-y: hidden; scroll-snap-type: x mandatory; scroll-behavior: smooth; scrollbar-width: none; }
.book::-webkit-scrollbar { display: none; }
.page { flex: 0 0 100%; height: 100%; scroll-snap-align: start; overflow-y: auto; position: relative; background: radial-gradient(110% 60% at 80% 0%, #12307a, #071a52 55%, #030a24); }
.page::before { content: ""; position: absolute; inset: 0; background: var(--pattern); opacity: .18; pointer-events: none; }
.in { position: relative; max-width: 760px; margin: 0 auto; padding-left: max(18px, env(safe-area-inset-left, 0px)); padding-right: max(18px, env(safe-area-inset-right, 0px)); padding-block: 28px 110px; }
.k { font-family: var(--display); letter-spacing: .25em; color: var(--gold); font-size: 13px; }
h1, h2 { font-family: var(--display); font-weight: 400; margin: 6px 0 0; line-height: .92; letter-spacing: .01em; text-wrap: balance; }
h2 { font-size: clamp(40px, 11vw, 68px); }
h2 em, h1 em { font-style: normal; color: var(--goldl); }
p { color: #d8e1ff; line-height: 1.55; max-width: 60ch; }
/* coberta */
.cover .in { min-height: 100%; display: grid; place-content: center; justify-items: center; text-align: center; padding-bottom: 120px; }
.cover img { width: min(46vw, 220px); filter: drop-shadow(0 20px 30px rgba(0,0,0,.5)); animation: pop .9s cubic-bezier(.3,1.5,.5,1) both; }
.cover h1 { font-size: clamp(64px, 19vw, 120px); margin-top: 18px; }
.cover .sub { font-family: var(--display); letter-spacing: .14em; color: #c9d5ff; margin-top: 14px; font-size: 15px; }
.cover .go { margin-top: 28px; }
@keyframes pop { from { opacity: 0; transform: scale(.6) rotate(-8deg); } }
.btn { font: inherit; font-family: var(--display); letter-spacing: .08em; font-size: 18px; border: 0; border-radius: 99px; padding: 12px 26px; cursor: pointer; background: linear-gradient(135deg, #f6e3a8, var(--gold)); color: var(--ink); }
.btn:focus-visible, .nav button:focus-visible, a:focus-visible, .dia:focus-visible { outline: 3px solid var(--goldl); outline-offset: 3px; }
/* llegenda i rols */
.legend { display: grid; gap: 10px; margin-top: 18px; }
.legend > div { display: grid; grid-template-columns: 70px 1fr; gap: 12px; align-items: center; background: var(--green); border-radius: 14px; padding: 12px 14px; font-size: 15px; }
.legend svg { width: 64px; height: 22px; }
.legend b { font-family: var(--display); font-weight: 400; letter-spacing: .06em; margin-right: 6px; font-size: 17px; }
.roles { display: grid; grid-template-columns: repeat(auto-fit, minmax(230px, 1fr)); gap: 12px; margin-top: 18px; }
.role { background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12); border-top: 4px solid var(--gold); border-radius: 16px; padding: 14px; }
.role-h { display: flex; gap: 8px; align-items: center; }
.role-h b { font-family: var(--display); font-weight: 400; font-size: 24px; letter-spacing: .02em; }
.role p { margin: 4px 0 0; font-size: 13px; color: #b9c6ee; }
.names { display: flex; flex-wrap: wrap; gap: 6px; margin-top: 10px; }
.names span { font-family: var(--display); font-size: 17px; letter-spacing: .04em; background: #fff; color: var(--ink); border-radius: 99px; padding: 4px 12px 2px; }
table.sig { width: 100%; border-collapse: collapse; margin-top: 16px; }
table.sig td { padding: 12px 8px; border-bottom: 1px solid rgba(255,255,255,.1); }
table.sig .c { font-family: var(--display); color: var(--gold); width: 44px; font-size: 18px; }
table.sig .n a { font-family: var(--display); font-size: 24px; color: #fff; text-decoration: none; letter-spacing: .02em; }
table.sig .s { text-align: right; color: #d8e1ff; font-size: 14px; }
/* separador */
.sect .big { position: absolute; right: -10px; bottom: 70px; font-family: var(--display); font-size: 48vh; line-height: .8; color: rgba(255,255,255,.05); pointer-events: none; }
.sect ul { list-style: none; padding: 0; margin: 26px 0 0; display: grid; gap: 10px; }
.sect li a { display: flex; gap: 14px; align-items: baseline; font-family: var(--display); font-size: 30px; color: #fff; text-decoration: none; letter-spacing: .02em; }
.sect li span { color: var(--goldl); font-size: 18px; }
/* jugada */
.play .head { display: flex; justify-content: space-between; align-items: flex-end; gap: 12px; }
.play .num { font-family: var(--display); font-size: 64px; line-height: .8; color: transparent; -webkit-text-stroke: 2px var(--goldl); }
.dia { display: block; width: 100%; margin-top: 16px; padding: 0; border: 3px solid #fff; border-radius: 16px; overflow: hidden; background: var(--green); cursor: zoom-in; box-shadow: 0 20px 40px rgba(0,0,0,.45); }
.dia img { display: block; width: 100%; height: auto; }
/* dorsals al dibuix (xifres del document de dorsals del club) */
.dia { position: relative; container-type: inline-size; }
.dn { position: absolute; transform: translate(-50%, -46%); display: flex; gap: .12cqw; height: 2.9cqw; pointer-events: none; }
.dn img { height: 100%; width: auto; display: block; }
.dn.n2 { height: 2.2cqw; } .dn.n3 { height: 1.7cqw; }
.dn .sep, .tn .sep { font-family: var(--display); font-style: normal; color: #d6121e; line-height: 1; display: flex; align-items: center; padding: 0 .1em; }
.dn .sep { font-size: 2.2cqw; } .dn.n3 .sep { font-size: 1.7cqw; }
.dn.me::before { content: ""; position: absolute; left: 50%; top: 42%; width: 7.6cqw; height: 7.6cqw; transform: translate(-50%, -50%); border-radius: 50%; border: .7cqw solid var(--goldl); box-shadow: 0 0 2.4cqw var(--gold), inset 0 0 1.2cqw rgba(246,215,122,.7); animation: me-pulse 1.4s ease-in-out infinite; }
@keyframes me-pulse { 50% { transform: translate(-50%, -50%) scale(1.12); opacity: .75; } }
.dz { position: relative; container-type: inline-size; width: min(100%, calc((100vh - 60px) * 1.594)); }
.dz > img { display: block; width: 100%; height: auto; border-radius: 10px; }
.num-d { display: inline-flex; gap: 2px; height: 1.05em; vertical-align: -.12em; background: #fff; border-radius: 6px; padding: 2px 5px; }
.num-d img { height: 100%; width: auto; }
.me-pick { display: grid; gap: 6px; margin-top: 18px; }
.me-pick span { font-family: var(--display); letter-spacing: .2em; color: var(--gold); font-size: 13px; }
.me-pick select { font: inherit; font-size: 18px; font-family: var(--display); letter-spacing: .04em; padding: 12px 14px; border-radius: 14px; border: 2px solid var(--gold); background: #fff; color: var(--ink); max-width: 420px; }
/* portada animada: escut amb llum daurada i partícules */
.sparks { position: absolute; inset: 0; width: 100%; height: 100%; pointer-events: none; }
.crest { position: relative; display: inline-block; width: min(46vw, 220px); animation: pop .9s cubic-bezier(.3,1.5,.5,1) both; filter: drop-shadow(0 20px 30px rgba(0,0,0,.5)) drop-shadow(0 0 24px rgba(217,178,90,.25)); }
.cover .crest img { display: block; width: 100%; animation: none; filter: none; }
.crest::after { content: ""; position: absolute; inset: 0; pointer-events: none;
  background: linear-gradient(110deg, transparent 30%, rgba(255,236,170,.0) 38%, rgba(255,244,200,.85) 50%, rgba(255,236,170,0) 62%, transparent 70%) no-repeat;
  background-size: 300% 100%; background-position: 150% 0;
  -webkit-mask: url(escut.png) center / contain no-repeat; mask: url(escut.png) center / contain no-repeat;
  animation: crest-light 5.5s 1s ease-in-out infinite; }
@keyframes crest-light { 0% { background-position: 150% 0; } 35%, 100% { background-position: -50% 0; } }
.btn-ghost { display: block; margin: 14px auto 0; font: inherit; font-family: var(--display); letter-spacing: .1em; font-size: 16px; color: var(--goldl); background: rgba(6,24,71,.5); border: 1.5px solid var(--gold); border-radius: 99px; padding: 10px 22px 8px; cursor: pointer; }
/* repàs abans del partit */
.story { position: fixed; inset: 0; z-index: 30; background: radial-gradient(120% 70% at 50% 0%, #12307a, #050f33 60%, #020818); color: #fff; display: flex; flex-direction: column; padding: calc(10px + env(safe-area-inset-top, 0px)) max(14px, env(safe-area-inset-right, 0px)) calc(16px + env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left, 0px)); user-select: none; -webkit-user-select: none; }
.st-bars { display: flex; gap: 4px; }
.st-bars i { flex: 1; height: 3px; border-radius: 3px; background: rgba(255,255,255,.22); overflow: hidden; }
.st-bars b { display: block; height: 100%; width: 0; background: var(--goldl); }
.st-x { position: absolute; z-index: 3; top: calc(22px + env(safe-area-inset-top, 0px)); right: max(14px, env(safe-area-inset-right, 0px)); width: 44px; height: 44px; border-radius: 50%; border: 0; background: rgba(255,255,255,.12); color: #fff; font-size: 20px; cursor: pointer; }
.st-body { flex: 1; display: flex; flex-direction: column; justify-content: center; gap: 14px; max-width: 720px; width: 100%; margin: 0 auto; animation: st-in .45s ease-out both; }
@keyframes st-in { from { opacity: 0; transform: translateY(14px) scale(.98); } }
.st-top { display: flex; align-items: center; gap: 10px; }
.st-code { font-family: var(--display); font-size: 22px; color: var(--ink); background: linear-gradient(135deg, #f6e3a8, var(--gold)); border-radius: 10px; padding: 4px 10px 2px; }
.story h2 { font-size: clamp(44px, 13vw, 84px); }
.st-dia { cursor: default; margin: 0; }
.st-sig { background: #fff; color: var(--ink); border-radius: 18px; padding: 14px 18px; border-left: 6px solid var(--gold); }
.st-sig span { font-family: var(--display); letter-spacing: .2em; color: #8a6412; font-size: 13px; }
.st-sig b { display: block; font-family: var(--display); font-weight: 400; font-size: clamp(30px, 9vw, 48px); line-height: 1; margin-top: 4px; }
.st-me { display: flex; align-items: center; gap: 12px; background: rgba(246,215,122,.14); border: 1.5px solid var(--gold); border-radius: 16px; padding: 10px 14px; }
.st-me b { display: block; font-family: var(--display); font-weight: 400; font-size: 21px; letter-spacing: .02em; color: var(--goldl); }
.st-prev, .st-next { position: absolute; top: 70px; bottom: 0; width: 34%; border: 0; background: none; cursor: pointer; z-index: 2; }
.st-prev { left: 0; } .st-next { right: 0; }
.st-prev:focus-visible, .st-next:focus-visible { outline: none; }
@media (prefers-reduced-motion: reduce) { .crest, .crest::after, .st-body { animation: none; } }
/* benvinguda: qui ets? */
.welcome { position: fixed; inset: 0; z-index: 40; overflow-y: auto; background: radial-gradient(120% 70% at 50% 0%, #12307a, #050f33 60%, #020818); color: #fff; transition: opacity .4s, transform .4s; }
.welcome.out { opacity: 0; transform: scale(1.04); pointer-events: none; }
.wl-in { max-width: 640px; margin: 0 auto; text-align: center; padding: calc(28px + env(safe-area-inset-top, 0px)) max(18px, env(safe-area-inset-right, 0px)) calc(28px + env(safe-area-inset-bottom, 0px)) max(18px, env(safe-area-inset-left, 0px)); }
.wl-crest { width: 92px; filter: drop-shadow(0 10px 20px rgba(0,0,0,.5)); animation: pop .9s cubic-bezier(.3,1.5,.5,1) both; }
.welcome .k { margin-top: 14px; }
.welcome h2 { font-size: clamp(54px, 16vw, 86px); }
.welcome p { margin: 10px auto 0; font-size: 15px; }
.wl-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(140px, 1fr)); gap: 10px; margin-top: 20px; text-align: left; }
.wl-p { display: flex; align-items: center; gap: 10px; font: inherit; background: #fff; color: var(--ink); border: 0; border-radius: 14px; padding: 10px 12px; cursor: pointer; min-height: 56px; border-left: 5px solid var(--gold); }
.wl-p b { font-family: var(--display); font-weight: 400; font-size: 19px; letter-spacing: .02em; line-height: 1; }
.wl-num { display: flex; gap: 2px; height: 30px; flex: none; }
.wl-num img { height: 100%; width: auto; }
.wl-p:focus-visible, .wl-skip:focus-visible { outline: 3px solid var(--goldl); outline-offset: 2px; }
.wl-skip { margin-top: 18px; font: inherit; font-size: 15px; color: #c9d5ff; background: none; border: 1px solid rgba(255,255,255,.3); border-radius: 99px; padding: 10px 22px; cursor: pointer; }
@media (prefers-reduced-motion: reduce) { .welcome { transition: none; } .wl-crest { animation: none; } }
/* fotos retallades de les jugadores (opcionals) */
.wl-p b i { display: none; }
.wl-grid.cards { grid-template-columns: repeat(auto-fill, minmax(104px, 1fr)); }
.wl-grid.cards .wl-p { position: relative; flex-direction: column; justify-content: flex-end; align-items: stretch; gap: 0; padding: 0; aspect-ratio: 3 / 4; min-height: 0; overflow: hidden; border: 0; border-radius: 14px; color: #fff;
  background:
    radial-gradient(55% 38% at 64% 30%, rgba(120,170,255,.38), transparent 70%),
    repeating-linear-gradient(-58deg, rgba(255,255,255,.045) 0 10px, transparent 10px 24px),
    linear-gradient(160deg, #16409e 0%, #0b2a6e 45%, #051640 100%);
  box-shadow: inset 0 0 0 1px rgba(246,215,122,.9), inset 0 0 0 3px #061847, inset 0 0 0 4px rgba(246,215,122,.4), 0 10px 22px rgba(0,0,0,.4); }
.wl-grid.cards .wl-p::before { content: ""; position: absolute; right: 7px; top: 7px; width: 26%; aspect-ratio: 1; z-index: 1; background: url(escut.png) center / contain no-repeat; opacity: .14; filter: grayscale(1) brightness(2); }
.wl-grid.cards .wl-num { position: absolute; left: 8px; top: 8px; height: 30%; z-index: 3; display: flex; gap: 1px; filter: drop-shadow(0 0 1px #061847) drop-shadow(0 0 1px #061847) drop-shadow(0 3px 4px rgba(0,0,0,.55)); }
.wl-grid.cards .wl-num i { display: block; height: 100%; aspect-ratio: 63 / 120; -webkit-mask: var(--m) center / contain no-repeat; mask: var(--m) center / contain no-repeat;
  background: linear-gradient(170deg, #fff6d6 0%, #f6d77a 30%, #d9b25a 55%, #a8812e 78%, #f3d98f 100%); }
.wl-grid.cards .wl-ph { position: absolute; right: -9%; bottom: 24px; height: 78%; width: auto; z-index: 2; filter: drop-shadow(0 8px 12px rgba(0,0,0,.5)); }
.wl-grid.cards .wl-p b { position: relative; z-index: 3; display: flex; align-items: center; justify-content: center; font-size: 15px; letter-spacing: .08em; padding: 8px 4px 6px; line-height: 1;
  background: linear-gradient(180deg, #0a2160, #061847); color: var(--goldl); border-top: 1.5px solid var(--gold); }
.wl-grid.cards .wl-p b::before { content: ""; position: absolute; left: 0; right: 0; bottom: 100%; height: 34px; background: linear-gradient(transparent, rgba(6,24,71,.92)); pointer-events: none; }
.wl-grid.cards .wl-p:not(:has(.wl-ph)) .wl-num { height: 40%; top: 20%; left: 50%; transform: translateX(-50%); }
.me-card.has-ph { position: relative; min-height: 132px; padding-right: 128px; background: linear-gradient(120deg, #fff 55%, #e9eefb); }
.me-ph { position: absolute; right: 6px; bottom: 0; height: 150%; max-height: 190px; width: auto; filter: drop-shadow(0 6px 12px rgba(6,24,71,.35)); }
.me-card.has-ph.shine { overflow: visible; margin-top: 64px; }
.cover .cover-me .cv-ph { height: 62px; width: 62px; filter: none; animation: none; object-fit: cover; object-position: top; border-radius: 50%; background: radial-gradient(circle at 50% 30%, #2a5bd0, #0b2a6e); border: 2px solid var(--gold); flex: none; }
.cover-me.has-ph .me-num { height: 44px; }
.st-ph { height: 64px; width: 64px; object-fit: cover; object-position: top; border-radius: 50%; background: #0b2a6e; border: 2px solid var(--gold); flex: none; }
/* portada amb el nom de la jugadora */
.cover-me { display: flex; align-items: center; gap: 14px; margin-top: 22px; background: #fff; color: var(--ink); border-radius: 18px; padding: 10px 18px 10px 12px; border-left: 6px solid var(--gold); text-align: left; animation: pop .9s .25s cubic-bezier(.3,1.5,.5,1) both; }
.cover-me .me-num { height: 54px; }
.cover-me span { display: block; font-family: var(--display); letter-spacing: .2em; color: #8a6412; font-size: 12px; }
.cover-me b { display: block; font-family: var(--display); font-weight: 400; font-size: 30px; line-height: 1; margin-top: 2px; }
/* índex visual */
.ix { display: grid; grid-template-columns: repeat(auto-fill, minmax(150px, 1fr)); gap: 12px; margin-top: 18px; }
.ix-card { display: flex; flex-direction: column; text-decoration: none; color: #fff; background: rgba(255,255,255,.07); border: 1px solid rgba(255,255,255,.12); border-radius: 14px; overflow: hidden; }
.ix-img { position: relative; display: block; background: var(--green); }
.ix-img img { display: block; width: 100%; height: auto; }
.ix-img i { position: absolute; left: 6px; top: 6px; font-style: normal; font-family: var(--display); font-size: 16px; color: var(--ink); background: linear-gradient(135deg, #f6e3a8, var(--gold)); border-radius: 8px; padding: 3px 7px 1px; }
.ix-img em { position: absolute; right: 6px; top: 6px; font-style: normal; font-family: var(--display); font-size: 11px; letter-spacing: .1em; color: var(--ink); background: #fff; border-radius: 8px; padding: 3px 6px 1px; box-shadow: 0 0 0 2px var(--goldl); }
.ix-card b { font-family: var(--display); font-weight: 400; font-size: 20px; letter-spacing: .02em; padding: 8px 10px 0; line-height: 1; }
.ix-card small { font-size: 13px; color: #c9d5ff; padding: 4px 10px 10px; }
/* dibuix que es dibuixa */
.dia img { transition: clip-path 1.5s cubic-bezier(.45,.05,.2,1), filter 1.5s; }
.dia.wait img { clip-path: circle(0% at 6% 8%); filter: saturate(.3); }
.dia .dn { transition: opacity .4s 1.2s, transform .5s 1.2s cubic-bezier(.3,1.6,.5,1); }
.dia.wait .dn { opacity: 0; transform: translate(-50%, -46%) scale(.3); }
.dia.draw img { clip-path: circle(150% at 6% 8%); }
/* brillantor de cromo */
.shine { position: relative; overflow: hidden; isolation: isolate; }
.shine::after { content: ""; position: absolute; inset: 0; pointer-events: none; z-index: 2; border-radius: inherit; opacity: 0; transition: opacity .35s;
  background: radial-gradient(180px circle at var(--mx, 50%) var(--my, 0%), rgba(246,215,122,.45), rgba(246,215,122,.12) 40%, transparent 70%),
    linear-gradient(115deg, transparent 35%, rgba(255,240,200,.55) 48%, transparent 60%) no-repeat;
  background-size: 100% 100%, 260% 100%; background-position: 0 0, 160% 0; box-shadow: inset 0 0 0 1.5px rgba(246,215,122,.7); }
@media (hover: hover) { .shine:hover::after { opacity: 1; } }
.shine.sweep::after { opacity: 1; animation: sweep .9s ease-out; }
@keyframes sweep { from { background-position: 0 0, 160% 0; } to { background-position: 0 0, -60% 0; } }
@media (prefers-reduced-motion: reduce) { .shine.sweep::after { animation: none; } .cover-me { animation: none; } }
.me-card { display: flex; align-items: center; gap: 16px; margin-top: 18px; background: #fff; color: var(--ink); border-radius: 18px; padding: 14px 16px; border-left: 6px solid var(--gold); }
.me-card b { display: block; font-family: var(--display); font-weight: 400; font-size: 32px; line-height: 1; }
.me-card span { font-family: var(--display); letter-spacing: .2em; color: #8a6412; font-size: 13px; }
.me-num { display: flex; gap: 3px; height: 62px; flex: none; }
.me-num img { height: 100%; width: auto; }
.me-sec { margin-top: 20px; }
.me-sec .roles { margin-top: 8px; }
.me-list { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 8px; }
.me-list li { display: flex; gap: 12px; align-items: baseline; background: rgba(255,255,255,.08); border-radius: 12px; padding: 10px 12px; color: #d8e1ff; font-size: 14px; }
.me-list b { font-family: var(--display); font-weight: 400; font-size: 22px; color: var(--goldl); min-width: 96px; letter-spacing: .02em; }
.me-plays { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 8px; }
.me-plays a { display: flex; gap: 12px; align-items: baseline; font-family: var(--display); font-size: 26px; color: #fff; text-decoration: none; background: rgba(255,255,255,.08); border-radius: 12px; padding: 8px 12px; }
.me-plays span { color: var(--goldl); font-size: 17px; }
.me-plays small { display: block; font-family: var(--body); font-size: 14px; color: #d8e1ff; letter-spacing: 0; margin-top: 2px; }
.tasks { margin-top: 14px; background: #fff; color: var(--ink); border-radius: 16px; padding: 14px 16px; }
.tasks .k { color: #8a6412; }
.tasks ul { list-style: none; padding: 0; margin: 8px 0 0; display: grid; gap: 8px; }
.tasks li { display: flex; gap: 12px; align-items: center; font-size: 15px; color: #2a3558; border-radius: 10px; padding: 4px 6px; }
.tasks { border-left: 6px solid var(--gold); }
.mine-h { display: flex; gap: 12px; align-items: center; margin-top: 8px; font-size: 14px; color: #2a3558; }
.me-num.sm { height: 40px; }
.tasks li { font-family: var(--display); font-size: 21px; color: var(--navy); letter-spacing: .02em; background: var(--ice); padding: 8px 12px; }
.me-tag { margin: 12px 0 0; font-family: var(--display); letter-spacing: .06em; font-size: 18px; color: var(--ink); background: linear-gradient(135deg, #f6e3a8, var(--gold)); border-radius: 12px; padding: 8px 12px; max-width: none; }
.names span.me { background: var(--goldl); box-shadow: 0 0 0 2px #fff; }
table.sig tr.me td { background: rgba(246,215,122,.18); }
ol.barrera li.me { background: rgba(246,215,122,.25); box-shadow: inset 0 0 0 2px var(--goldl); }
@media (prefers-reduced-motion: reduce) { .dn.me::before { animation: none; } }
.signal { margin-top: 14px; display: grid; grid-template-columns: auto 1fr; gap: 14px; align-items: center; background: #fff; color: var(--ink); border-radius: 16px; padding: 14px 16px; }
.signal .hand { width: 54px; height: 54px; border-radius: 50%; background: linear-gradient(135deg, #f6e3a8, var(--gold)); display: grid; place-items: center; font-size: 26px; }
.signal .k { color: #8a6412; }
.signal b { display: block; font-family: var(--display); font-weight: 400; font-size: 30px; line-height: 1; margin-top: 2px; }
.hint { font-size: 13px; color: #9fb0e0; margin-top: 10px; }
.pos { margin-top: 14px; background: #fff; color: var(--ink); border-radius: 16px; padding: 14px 16px; }
.pos .k { color: #8a6412; }
.pos ul { list-style: none; padding: 0; margin: 8px 0 0; display: grid; grid-template-columns: repeat(auto-fit, minmax(220px, 1fr)); gap: 8px 16px; }
.pos li { display: flex; gap: 10px; align-items: baseline; font-size: 14px; color: #2a3558; }
.pos li b { font-family: var(--display); font-weight: 400; font-size: 20px; color: var(--navy); min-width: 92px; letter-spacing: .02em; }
.pos li em { display: block; font-style: normal; font-family: var(--display); font-size: 17px; color: var(--royal); letter-spacing: .02em; }
.resp { display: grid; grid-template-columns: repeat(auto-fit, minmax(280px, 1fr)); gap: 22px; margin-top: 18px; }
.resp table.sig .c { width: 110px; }
.resp table.sig .n { font-family: var(--display); font-size: 22px; }
ol.barrera { list-style: none; padding: 0; margin: 12px 0 0; display: grid; gap: 8px; }
ol.barrera li { display: flex; gap: 12px; align-items: center; font-family: var(--display); font-size: 22px; background: rgba(255,255,255,.07); border-radius: 12px; padding: 8px 12px; }
ol.barrera li span { width: 34px; height: 34px; border-radius: 50%; background: linear-gradient(135deg, #f6e3a8, var(--gold)); color: var(--ink); display: grid; place-items: center; font-size: 18px; }
/* fi */
.back .in { min-height: 100%; display: grid; place-content: center; justify-items: center; text-align: center; }
.back img { width: 150px; }
.back h2 { margin-top: 16px; }
/* navegació */
.nav { position: fixed; left: 0; right: 0; bottom: 0; z-index: 5; display: flex; align-items: center; justify-content: space-between; gap: 8px;
  padding: 10px max(14px, env(safe-area-inset-right, 0px)) calc(10px + env(safe-area-inset-bottom, 0px)) max(14px, env(safe-area-inset-left, 0px));
  background: rgba(6,24,71,.92) var(--pattern); border-top: 2px solid var(--gold); backdrop-filter: blur(8px); }
.nav button { font: inherit; font-family: var(--display); font-size: 16px; letter-spacing: .06em; color: #fff; background: rgba(255,255,255,.1); border: 1px solid rgba(255,255,255,.2); border-radius: 99px; padding: 8px 14px; cursor: pointer; min-width: 44px; }
.nav button:disabled { opacity: .35; cursor: default; }
.nav .mid { display: flex; align-items: center; gap: 10px; min-width: 0; }
.nav .count { font-family: var(--display); color: var(--goldl); font-size: 16px; font-variant-numeric: tabular-nums; white-space: nowrap; }
.nav .bar { width: min(28vw, 180px); height: 4px; border-radius: 4px; background: rgba(255,255,255,.15); overflow: hidden; }
.nav .bar i { display: block; height: 100%; width: 0; background: var(--goldl); transition: width .25s; }
/* zoom */
.zoom { position: fixed; inset: 0; z-index: 10; background: rgba(3,10,36,.96); display: grid; place-items: center; padding: max(12px, env(safe-area-inset-top, 0px)) max(12px, env(safe-area-inset-right, 0px)) max(12px, env(safe-area-inset-bottom, 0px)) max(12px, env(safe-area-inset-left, 0px)); cursor: zoom-out; }
.zoom > img { max-width: 100%; max-height: 100%; border-radius: 10px; }
.zoom span { position: absolute; top: calc(14px + env(safe-area-inset-top, 0px)); right: 18px; font-family: var(--display); color: var(--goldl); letter-spacing: .1em; }
@media (orientation: landscape) and (max-height: 520px) { .play .in { display: grid; grid-template-columns: 1.5fr 1fr; gap: 0 18px; align-items: start; } .play .head, .play .signal, .play .hint { grid-column: 2; } .play .dia { grid-column: 1; grid-row: 1 / span 4; } }
@media (prefers-reduced-motion: reduce) { .book { scroll-behavior: auto; } .cover img { animation: none; } .nav .bar i { transition: none; } }
"""
    css += EDITOR_CSS
    js = open(os.path.join(os.path.dirname(os.path.abspath(__file__)), "ebook.js"), encoding="utf-8").read().replace("'__SKELETON__'", json.dumps(SKELETON)).replace("'__PREMATCH__'", json.dumps(os.environ.get("ABP_PREMATCH", "on")))
    data = json.dumps({k: v for k, v in _d.items() if not k.startswith("_")}, ensure_ascii=False).replace("<", "\\u003c")
    # La pàgina es dibuixa amb ebook.js a partir de les dades; així el mode edició la pot tornar a publicar sola.
    doc = f"""<title>Llibre d'ABP</title>
<meta name="claude:viewport-fit-sides" content="cover">
<style id="css">{css}</style>
<main class="book" id="book"></main>
<nav class="nav" aria-label="Pàgines"><button id="prev" type="button" aria-label="Pàgina anterior">←</button>
<div class="mid"><button id="me" type="button">JO</button><button id="toc" type="button">ÍNDEX</button><span class="count" id="count">1 / 1</span><span class="bar" aria-hidden="true"><i id="bar"></i></span></div>
<button id="next" type="button" aria-label="Pàgina següent">→</button></nav>
<script type="application/json" id="abp-data">{data}</script>
<script id="app">{js}</script>"""
    open(os.path.join(D, "ebook.html"), "w").write(doc)

# L'inici de la pàgina tal com el posa l'eina de publicar (el mode edició el necessita per tornar-se a publicar).
SKELETON = ('<!doctype html><html><head><meta charset=utf8><meta name=viewport content="width=device-width,initial-scale=1,viewport-fit=cover">'
            '<style>:root{color-scheme:light;box-sizing:border-box;padding-top:env(safe-area-inset-top,0px);padding-bottom:env(safe-area-inset-bottom,0px)}'
            'html{scroll-padding-top:env(safe-area-inset-top,0px)}body{margin:0;padding:0;font:14px -apple-system,BlinkMacSystemFont,sans-serif;background:#fff;color:#000}'
            'img{max-width:100%}[hidden]:not([hidden=until-found i]){display:none!important}</style></head><body>\n')

EDITOR_CSS = """
/* mode edició (només el veu qui pot editar l'e-book) */
.ed-open { position: fixed; top: calc(12px + env(safe-area-inset-top, 0px)); right: max(12px, env(safe-area-inset-right, 0px)); z-index: 6; font: inherit; font-family: var(--display); letter-spacing: .1em; font-size: 15px; border: 0; border-radius: 99px; padding: 9px 16px 7px; cursor: pointer; background: linear-gradient(135deg, #f6e3a8, var(--gold)); color: var(--ink); box-shadow: 0 8px 20px rgba(0,0,0,.4); }
.ed { position: fixed; inset: 0; z-index: 20; background: #f3f5fb; color: var(--ink); display: flex; flex-direction: column; font-family: var(--body); }
.ed-in { flex: 1; overflow-y: auto; padding: max(16px, env(safe-area-inset-top, 0px)) max(16px, env(safe-area-inset-right, 0px)) 24px max(16px, env(safe-area-inset-left, 0px)); }
.ed-in > * { max-width: 820px; margin-left: auto; margin-right: auto; }
.ed-h { display: flex; justify-content: space-between; align-items: flex-start; gap: 12px; }
.ed-h .k { color: #8a6412; }
.ed-h h2 { font-size: clamp(34px, 9vw, 52px); color: var(--navy); }
.ed-h h2 em { color: var(--royal); }
.ed-x { font: inherit; font-size: 22px; width: 44px; height: 44px; border-radius: 50%; border: 1px solid #c9d1e8; background: #fff; color: var(--ink); cursor: pointer; flex: none; }
.ed-tabs { display: flex; gap: 6px; margin: 16px auto 14px; }
.ed-tabs button { flex: 1; font: inherit; font-family: var(--display); letter-spacing: .08em; font-size: 18px; padding: 10px 8px 8px; border-radius: 12px; border: 1px solid #c9d1e8; background: #fff; color: var(--navy); cursor: pointer; }
.ed-tabs button[aria-selected="true"] { background: var(--navy); color: var(--goldl); border-color: var(--navy); }
.ed-body { display: grid; gap: 12px; }
.ed-play, .ed-box { background: #fff; border: 1px solid #dbe1f0; border-radius: 16px; padding: 12px; box-shadow: 0 4px 14px rgba(6,24,71,.06); }
.ed-play { display: grid; grid-template-columns: minmax(110px, 200px) 1fr; gap: 12px; align-items: start; }
.ed-thumb { position: relative; padding: 0; border: 0; border-radius: 10px; overflow: hidden; cursor: pointer; background: var(--green); }
.ed-thumb img { display: block; width: 100%; height: auto; }
.ed-thumb span { position: absolute; left: 0; right: 0; bottom: 0; background: rgba(6,24,71,.8); color: #fff; font-size: 12px; padding: 4px; }
.ed-fields { display: grid; gap: 8px; min-width: 0; }
.ed-row { display: flex; gap: 8px; align-items: center; margin-top: 6px; }
.ed-row:first-child { margin-top: 0; }
.ed-row > input { flex: 1; min-width: 0; }
.ed label { display: grid; gap: 3px; font-size: 13px; font-weight: 600; color: var(--muted); }
.ed input[type=text], .ed select { font: inherit; font-size: 16px; color: var(--ink); padding: 9px 11px; border: 1px solid #c9d1e8; border-radius: 10px; background: #fff; width: 100%; box-sizing: border-box; }
.ed select { width: auto; flex: 1; }
.ed-short { flex: none !important; width: 104px !important; }
.ed-icon { flex: 0 0 56px !important; text-align: center; }
.ed-code { font-family: var(--display); font-weight: 400; font-size: 22px; color: var(--royal); min-width: 40px; }
.ed-btns button, .ed-row > button { font: inherit; font-size: 15px; min-width: 44px; min-height: 40px; padding: 0 12px; border-radius: 10px; border: 1px solid #c9d1e8; background: #fff; color: var(--ink); cursor: pointer; }
.ed button:disabled { opacity: .35; cursor: default; }
.ed .ed-del { color: #b3261e; border-color: #f0c5c1; margin-left: auto; }
.ed-note { margin: 0; font-size: 13px; color: var(--muted); }
.ed-add { font: inherit; font-family: var(--display); letter-spacing: .06em; font-size: 18px; padding: 12px; border-radius: 14px; border: 2px dashed var(--gold); background: #fffaf0; color: var(--navy); cursor: pointer; margin-top: 8px; width: 100%; }
.ed-box h3 { font-family: var(--display); font-weight: 400; letter-spacing: .06em; font-size: 20px; color: var(--navy); margin: 4px 0 8px; }
.ed-box h3 ~ h3 { margin-top: 16px; }
.ed-lbl { display: block; font-size: 13px; font-weight: 600; color: var(--muted); margin: 10px 0 4px; }
.ed-chips { display: flex; flex-wrap: wrap; gap: 6px; align-items: center; }
.ed-chips span { display: inline-flex; align-items: center; gap: 2px; background: var(--navy); color: #fff; border-radius: 99px; padding: 3px 4px 3px 12px; font-size: 15px; font-weight: 600; }
.ed-chips span button { font: inherit; font-size: 18px; width: 30px; height: 30px; border: 0; border-radius: 50%; background: none; color: var(--goldl); cursor: pointer; }
.ed-chips input { flex: 1; min-width: 150px; }
.ed-pos { display: grid; grid-template-columns: 110px 1fr 1fr; gap: 8px; align-items: end; padding: 8px 0; border-top: 1px solid #eef1f8; }
.ed-pos b { font-family: var(--display); font-weight: 400; font-size: 20px; color: var(--navy); padding-bottom: 10px; }
.ed-f { display: flex; gap: 10px; align-items: center; justify-content: flex-end; flex-wrap: wrap; padding: 10px max(16px, env(safe-area-inset-right, 0px)) calc(10px + env(safe-area-inset-bottom, 0px)) max(16px, env(safe-area-inset-left, 0px)); background: var(--navy); border-top: 2px solid var(--gold); }
.ed-msg { flex: 1 1 100%; margin: 0; font-size: 14px; font-weight: 600; color: #fff; }
.ed-msg.ok { color: #9be3b1; } .ed-msg.err { color: #ffb4ab; } .ed-msg.warn { color: var(--goldl); }
.ed-cancel { font: inherit; font-size: 15px; padding: 10px 16px; border-radius: 99px; border: 1px solid rgba(255,255,255,.35); background: none; color: #fff; cursor: pointer; }
.ed button:focus-visible, .ed input:focus-visible, .ed select:focus-visible, .ed-open:focus-visible { outline: 3px solid var(--royal); outline-offset: 2px; }
.ed-nums { display: flex; flex-wrap: wrap; gap: 6px; align-items: end; margin: 8px 0; }
.ed-nums button { font: inherit; font-family: var(--display); font-size: 20px; min-width: 48px; min-height: 44px; border-radius: 10px; border: 1px solid #c9d1e8; background: #fff; color: var(--navy); cursor: pointer; }
.ed-nums button.used { background: #e7ecf7; color: #8a94b4; }
.ed-nums button[aria-pressed="true"] { background: var(--navy); color: var(--goldl); border-color: var(--navy); }
.ed-other { width: 110px; }
.ed input[type=number] { font: inherit; font-size: 16px; color: var(--ink); padding: 9px 10px; border: 1px solid #c9d1e8; border-radius: 10px; background: #fff; width: 100%; box-sizing: border-box; }
.ed-place { position: relative; container-type: inline-size; border-radius: 12px; overflow: hidden; cursor: crosshair; margin: 8px 0; touch-action: manipulation; }
.ed-place > img { display: block; width: 100%; height: auto; }
.ed-place .dn { pointer-events: none; }
.ed-place .dn.cnt { height: auto; width: 2.4cqw; min-width: 20px; aspect-ratio: 1; border-radius: 50%; background: var(--gold); color: var(--navy); font: 400 13px/1 var(--display); display: grid; place-items: center; box-shadow: 0 0 0 2px #fff; }
.ed-spot { border-top: 1px solid #eef1f8; padding-top: 10px; margin-top: 10px; }
.ed-task { display: grid; grid-template-columns: 1fr 44px; gap: 8px; align-items: end; margin-top: 6px; }
.ed-task .ed-del { margin: 0; min-height: 40px; border-radius: 10px; border: 1px solid #f0c5c1; background: #fff; cursor: pointer; font: inherit; }
.ed-sq { display: grid; grid-template-columns: 72px 1fr 1.3fr 44px; gap: 6px; align-items: center; margin-top: 6px; }
.ed-sq .ed-del { margin: 0; min-height: 40px; border-radius: 10px; border: 1px solid #f0c5c1; background: #fff; cursor: pointer; font: inherit; }
.ed-chipadd { font: inherit; font-size: 14px; font-weight: 600; padding: 6px 12px; border-radius: 99px; border: 1px dashed var(--royal); background: #fff; color: var(--royal); cursor: pointer; }
@media (max-width: 560px) { .ed-sq { grid-template-columns: 64px 1fr 44px; } .ed-sq input[data-sq="aka"] { grid-column: 1 / -1; grid-row: 2; } }
@media (max-width: 560px) { .ed-play { grid-template-columns: 1fr; } .ed-pos { grid-template-columns: 1fr; } .ed-pos b { padding: 0; } }
"""

book(); ebook(); print("ok")
