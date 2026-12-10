import base64, json, os, re, sys
# Ús: python3 -I extract.py <carpeta>
# Treu les dades de l'e-book publicat (index.html, que el míster pot haver canviat des del mode edició)
# i les desa a data.json. Els dibuixos nous que hi hagi dins la pàgina (data:image/…) es desen a img/abp-NN.jpg.
D = os.path.abspath(sys.argv[1] if len(sys.argv) > 1 else ".")
page = open(os.path.join(D, "index.html"), encoding="utf-8").read()
m = re.search(r'<script type="application/json" id="abp-data">(.*?)</script>', page, re.S)
if not m:
    sys.exit("index.html no porta dades (és una versió antiga): fes servir el data.json publicat")
data = json.loads(m.group(1))
os.makedirs(os.path.join(D, "img"), exist_ok=True)
used = {p["img"] for p in data["plays"] if not p["img"].startswith("data:")} | set(os.listdir(os.path.join(D, "img")))
n, new = 1, []
for p in data["plays"]:
    mm = re.match(r"data:image/(jpeg|png|webp);base64,(.+)", p["img"], re.S)
    if not mm:
        continue
    while f"abp-{n:02d}.jpg" in used:
        n += 1
    name = f"abp-{n:02d}.jpg"; used.add(name)
    raw = base64.b64decode(mm.group(2))
    if mm.group(1) != "jpeg":
        name = name[:-4] + "." + ("png" if mm.group(1) == "png" else "webp")
    open(os.path.join(D, "img", name), "wb").write(raw)
    p["img"] = name; new.append(name)
old = {}
try:
    old = json.load(open(os.path.join(D, "data.json"), encoding="utf-8"))
except FileNotFoundError:
    pass
if "_comment" in old:
    data = {"_comment": old["_comment"], **data}
json.dump(data, open(os.path.join(D, "data.json"), "w", encoding="utf-8"), ensure_ascii=False, indent=1)
print("dades:", len(data["plays"]), "jugades; dibuixos nous:", ", ".join(new) or "cap")
