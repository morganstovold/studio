#!/bin/zsh
# Use: export.sh <folder name> <prototype id>   Copies one prototype's facts, site text and photos out of Studio (read-only).
L=/private/tmp/claude-501/s/611416451836/scratchpad/lab; D=$L/$1; mkdir -p $D/img $D/shots
# The live database is the most recently written one; an older stack name can leave a stale file beside it.
DB="file:$(ls -t "${0:A:h}"/../.alchemy/local/d1/cloudflare-runtime-D1DatabaseObject/*.sqlite | grep -v metadata | head -1)?mode=ro"
sqlite3 "$DB" "select json_object('name',c.name,'city',c.city,'state',c.state,'category',c.category,'phone',c.phone,'email',c.email,'address',c.address,'website',c.website) from companies c join prototypes p on p.companyId=c.id where p.id='$2'" > $D/facts.json
sqlite3 "$DB" "select json_extract(study,'\$.pages') from prototypes where id='$2'" > $D/pages.json
sqlite3 "$DB" "select pictures from prototypes where id='$2'" > $D/pictures.json
T=$(sqlite3 "$DB" "select token from prototypes where id='$2'")
cd $D/img
for n in $(python3 -c "import json;print(' '.join(str(x['n']) for x in json.load(open('../pictures.json'))))"); do
  curl -s -o $n.bin "http://localhost:1440/c/$T/i/$n"; t=$(file -b --mime-type $n.bin)
  case $t in image/jpeg) e=jpg;; image/png) e=png;; image/gif) e=gif;; image/webp) e=webp;; image/svg*) e=svg;; *) e=bin;; esac; mv $n.bin $n.$e
done
cd $D && python3 - <<'PY'
import json,os
p=json.load(open('pictures.json'))
files={int(f.split('.')[0]):f for f in os.listdir('img')}
cells=''.join(f'<figure><img src="img/{files[x["n"]]}"><figcaption>image-{x["n"]} · {x["kind"]} · {x.get("width")}×{x.get("height")}{" · EXCLUDED" if x.get("off") else ""}</figcaption></figure>' for x in p if x["n"] in files)
open('contact.html','w').write(f'<style>body{{margin:12px;font:13px system-ui;display:grid;grid-template-columns:repeat(6,1fr);gap:10px}}figure{{margin:0}}img{{width:100%;height:200px;object-fit:contain;background:#eee}}</style>{cells}')
json.dump(files,open('files.json','w')); print(len(p),'pictures')
PY
rows=$(( ($(python3 -c "import json;print(len(json.load(open('$D/pictures.json'))))") + 5) / 6 ))
"/Applications/Google Chrome.app/Contents/MacOS/Google Chrome" --headless=new --hide-scrollbars --window-size=1500,$((rows*245+40)) --screenshot=$D/contact.png file://$D/contact.html >/dev/null 2>&1
cat $D/facts.json
