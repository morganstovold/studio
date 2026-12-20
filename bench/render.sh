#!/bin/zsh
# Use: render.sh <business folder> <name>   e.g. render.sh cyclone a1
# Reads <folder>/<name>.html, fills in the pictures, draws it, and saves pictures in <folder>/shots/<name>-*.jpg
L=/private/tmp/claude-501/s/611416451836/scratchpad/lab
cd $L/$1 || exit 1
python3 - "$2" <<'PY'
import sys,json,re
name=sys.argv[1]
files=json.load(open('files.json'))
s=open(name+'.html').read()
missing=set()
def rep(m):
    n=m.group(1)
    if n not in files: missing.add(n); return m.group(0)
    return 'img/'+files[n]
s=re.sub(r'\bimage-(\d+)\b',rep,s)
open(name+'.r.html','w').write(s)
print(len(s),'characters')
if missing: print('THESE PICTURES DO NOT EXIST:',sorted(missing))
PY
rm -f shots/$2-*.jpg
bun $L/shot.ts $2.r.html shots $2
ls shots | grep "^$2-" | tr '\n' ' '
