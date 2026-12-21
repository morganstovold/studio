/**
 * The layouts every page is built from. Each one was checked from a small phone to a wide screen, so a page made of
 * them cannot overlap or fall apart. Claude picks them, fills them and sets the colors, type and shape.
 * They sit in a layer of their own: anything a page says for itself wins.
 */
/**
 * The call button on a phone: small, in the bottom corner, floating over the page. It was once a bar across the whole
 * bottom edge, which took too much of a small screen. Pages saved with the bar are given this when they are shown,
 * including older ones where the bar is the link itself and carries its own colors, and ones whose links are plain
 * links with no button class: those are given a dark pill, or they would sit on the page with no background at all.
 * No space is added under the page for it. A blank band below the footer looked worse than a button over its corner.
 */
export const CALLBAR = `.callbar{display:none}
@media(max-width:47.99rem){.callbar{position:fixed;inset:auto .75rem calc(.75rem + env(safe-area-inset-bottom)) auto;z-index:9;display:flex;gap:.5rem}div.callbar{width:auto!important;height:auto!important;left:auto!important;right:.75rem!important;bottom:calc(.75rem + env(safe-area-inset-bottom))!important;top:auto!important;transform:none!important;grid-template-columns:none!important;padding:0!important;background:none;border:0!important;color:var(--ink)}div.callbar>a:not(.button){display:inline-flex;align-items:center;gap:.4rem;width:auto;height:2.75rem;min-height:0;padding:0 1.1rem;border:0;border-radius:999px;background:var(--dark,#141816);color:var(--on-dark,#fff);font-size:.9375rem;font-weight:600;text-decoration:none;box-shadow:0 .4rem 1.2rem rgb(0 0 0/.25)}a.callbar{width:auto;height:2.75rem;padding:0 1.1rem;border-radius:999px;font-size:.9375rem;box-shadow:0 .4rem 1.2rem rgb(0 0 0/.25)}.callbar .button{min-height:2.75rem;padding:.35rem 1.1rem;font-size:.9375rem;box-shadow:0 .4rem 1.2rem rgb(0 0 0/.25)}.callbar .button.quiet{background:var(--background)}body:has(.callbar){padding-bottom:0!important}body:has(.callbar) .foot{padding-bottom:calc(clamp(1.5rem,3vw,2.5rem) + 4rem)}body:has(.callbar) .foot:has(.foot-big){padding-bottom:4rem}}`;

/**
 * The menu on a phone or tablet: a panel that slides in from the right over a dimmed page, with no script. The dimmed
 * part and the close mark belong to the Menu button itself, so touching either one closes it. Pages saved when the
 * menu was a plain drop-down are given this when they are shown. It insists on its own shape, background and text
 * color, because a design that lays its header over a photo styles the menu for that and the panel came out see-through.
 */
export const MENU = `.menu[open]>:not(summary){position:fixed!important;inset:0 0 0 auto!important;z-index:41;width:min(21rem,86vw)!important;max-width:none!important;display:grid!important;align-content:start;gap:0!important;overflow-y:auto;margin:0!important;padding:4.75rem var(--edge,1.25rem) 2rem!important;border:0!important;border-radius:0!important;background:var(--background,#fff)!important;color:var(--ink,#171a18)!important;box-shadow:-1rem 0 3rem rgb(0 0 0/.25)!important}
.menu[open]>:not(summary) a{display:block;padding:.85rem 0!important;border:0!important;border-bottom:1px solid color-mix(in srgb,currentColor 18%,transparent)!important;background:none!important;color:inherit!important;font-size:1.125rem!important;font-weight:500;text-decoration:none!important;text-shadow:none!important}
details.menu{margin:0!important;padding:0!important;border:0!important;background:none!important}
.menu:not([open]) summary::after{content:none!important}
body *:has(.menu[open]){overflow:visible!important;transform:none!important;filter:none!important;backdrop-filter:none!important;-webkit-backdrop-filter:none!important;perspective:none!important;contain:none!important;will-change:auto!important}
.menu[open] summary::before{content:""!important;position:fixed;inset:0;z-index:40;background:rgb(0 0 0/.5);cursor:default}
.menu[open] summary::after{content:"\\2715"!important;position:fixed!important;margin:0!important;transform:none!important;top:1.1rem;right:var(--edge,1.25rem);z-index:42;display:grid;place-items:center;width:2.75rem;height:2.75rem;border:1.5px solid currentColor;border-radius:999px;color:var(--ink,#171a18);font-size:1rem;line-height:1;text-shadow:none}
html:has(.menu[open]){overflow:hidden}
@media(prefers-reduced-motion:no-preference){.menu[open]>:not(summary){animation:drawer .28s cubic-bezier(.2,.7,.2,1)}.menu[open] summary::before{animation:dim .28s ease-out}@keyframes drawer{from{translate:100% 0}}@keyframes dim{from{opacity:0}}}`;

const CSS = `
@layer kit{
:root{--background:#fff;--surface:#f3f4f2;--ink:#171a18;--muted:#565d59;--brand:#24483e;--on-brand:#fff;--accent:#24483e;--on-accent:#fff;--dark:#141816;--on-dark:#fff;--display:Georgia,serif;--text:system-ui,sans-serif;--display-weight:600;--display-case:none;--display-tracking:-.02em;--h1:4.75rem;--h2:3.5rem;--radius:.5rem;--wide:clamp(80rem,86vw,104rem);--edge:clamp(1.25rem,4.5vw,4rem);--section:clamp(3.75rem,7.5vw,7rem);--gap:clamp(1.25rem,2.2vw,2rem);--line:color-mix(in srgb,currentColor 18%,transparent)}
*,::before,::after{box-sizing:border-box}
html{scroll-behavior:smooth;scroll-padding-top:6rem;-webkit-text-size-adjust:100%}
body{margin:0;background:var(--background);color:var(--ink);font-family:var(--text);font-size:clamp(1.0625rem,.98rem + .25vw,1.3125rem);line-height:1.6;overflow-wrap:break-word}
h1,h2,h3,p,ul,ol,dl,dt,dd,figure,blockquote{margin:0;padding:0}
ul,ol{list-style:none}
img,svg{display:block;max-width:100%}
img{object-fit:cover}
a{color:inherit;text-underline-offset:.2em;text-decoration-thickness:1px}
h1,h2,h3,.big{font-family:var(--display);font-weight:var(--display-weight);text-transform:var(--display-case);letter-spacing:var(--display-tracking);line-height:1.06;text-wrap:balance}
h1{font-size:clamp(2.5rem,1.35rem + 4.6vw,var(--h1))}
h2{font-size:clamp(2rem,1.3rem + 2.6vw,var(--h2))}
h3{font-size:clamp(1.25rem,1.15rem + .4vw,1.5rem);line-height:1.2;letter-spacing:calc(var(--display-tracking) / 2)}
p{text-wrap:pretty}
:focus-visible{outline:3px solid var(--accent);outline-offset:3px}
.wrap{width:min(100% - 2*var(--edge),var(--wide));margin-inline:auto}
.part{padding-block:var(--section)}
.part.snug{padding-block:clamp(2rem,4vw,3.25rem)}
.on-surface{background:var(--surface)}
.on-brand{background:var(--brand);color:var(--on-brand);--muted:color-mix(in srgb,var(--on-brand) 86%,var(--brand))}
.on-dark{background:var(--dark);color:var(--on-dark);--muted:color-mix(in srgb,var(--on-dark) 80%,var(--dark))}
.on-accent{background:var(--accent);color:var(--on-accent);--muted:var(--on-accent)}
.hit{font-style:normal;color:var(--accent)}
.on-brand :focus-visible,.on-dark :focus-visible{outline-color:currentColor}
.lead{font-size:clamp(1.125rem,1.05rem + .4vw,1.375rem);line-height:1.5;color:var(--muted);max-width:38rem}
.small{font-size:.9375rem;color:var(--muted)}
.actions{display:flex;flex-wrap:wrap;align-items:center;gap:.875rem 1.5rem}
.button{display:inline-flex;align-items:center;justify-content:center;gap:.6rem;min-height:3.25rem;padding:.75rem 1.5rem;border:1.5px solid var(--accent);border-radius:min(var(--radius),1.75rem);background:var(--accent);color:var(--on-accent);font-weight:600;line-height:1.25;text-align:center;text-decoration:none;transition:filter .15s,background-color .15s,color .15s}
.button:hover{filter:brightness(1.1)}
.button.quiet{background:transparent;border-color:currentColor;color:inherit}
.button svg{width:1.15em;height:1.15em;flex:none}
.link{font-weight:600;text-decoration-color:var(--accent);text-decoration-thickness:2px}

.nowrap{white-space:nowrap}
.strip{background:var(--dark);color:var(--on-dark);font-size:.9375rem;line-height:1.4}
.strip .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.25rem 2rem;padding-block:.6rem}
@media(max-width:47.99rem){.strip .wrap>*+*{display:none}}
.top{position:sticky;top:0;z-index:10;background:var(--background);color:var(--ink);border-bottom:1px solid var(--line)}
.top .wrap{display:flex;align-items:center;gap:1rem clamp(1.25rem,2.5vw,2.5rem);min-height:4.75rem;padding-block:.6rem}
.name{margin-right:auto;min-width:0;font-family:var(--display);font-weight:var(--display-weight);font-size:clamp(1.125rem,1rem + .6vw,1.5rem);line-height:1.15;letter-spacing:calc(var(--display-tracking) / 2);text-decoration:none}
.name img{height:clamp(2.5rem,2rem + 1.6vw,3.5rem);width:auto;max-width:min(15rem,52vw);object-fit:contain;object-position:left}
.links{display:none;gap:clamp(1rem,2vw,2rem)}
.links a{font-weight:500;font-size:1rem;text-decoration:none;white-space:nowrap}
.links a:hover{text-decoration:underline}
.top .button{min-height:2.875rem;padding:.5rem 1.15rem;white-space:nowrap;font-size:1rem}
.menu summary{display:flex;align-items:center;min-height:2.875rem;padding:0 1rem;border:1.5px solid currentColor;border-radius:min(var(--radius),1.5rem);font-weight:600;font-size:1rem;cursor:pointer;list-style:none}
.menu summary::-webkit-details-marker{display:none}
${MENU}
.menu a{padding:.85rem 0;border-bottom:1px solid var(--line);font-size:1.125rem;font-weight:500;text-decoration:none}
@media(max-width:47.99rem){.top .button{display:none}}
@media(min-width:64rem){.links{display:flex}.menu{display:none}}

.over{position:relative;isolation:isolate;display:flex;align-items:flex-end;overflow:hidden;background:var(--dark);color:var(--on-dark);--muted:var(--on-dark)}
.over>img{position:absolute;inset:0;z-index:-2;width:100%;height:100%}
.over::after{content:"";position:absolute;inset:0;z-index:-1;background:linear-gradient(90deg,color-mix(in srgb,var(--dark) 88%,transparent),color-mix(in srgb,var(--dark) 62%,transparent) 42%,transparent 78%),linear-gradient(0deg,color-mix(in srgb,var(--dark) 55%,transparent),transparent 55%)}
.over>.wrap{padding-block:clamp(3rem,6vw,5.5rem);min-height:clamp(28rem,38vw,50rem);display:flex;align-items:flex-end}
.over.open>.wrap{min-height:clamp(32rem,calc(100svh - 8rem),50rem)}
.over.middle>.wrap{align-items:center}
.over.right::after{transform:scaleX(-1)}
.over.right>.wrap{justify-content:flex-end}
.words{display:grid;gap:clamp(1.1rem,1.8vw,1.6rem);justify-items:start;max-width:41rem}
.words .actions{margin-top:.5rem}
@media(max-width:47.99rem){.over{display:block}.over>img{position:static;height:auto;aspect-ratio:5/4}.over::after{display:none}.over>.wrap,.over.open>.wrap{min-height:0;display:block;padding-block:2.25rem 3rem}}

.split{display:grid;background:var(--background)}
.split>.words{padding:clamp(2.5rem,5vw,5rem) var(--edge);align-content:center;max-width:none}
.split>.words>*{max-width:36rem}
.split>img{width:100%;aspect-ratio:5/4}
.split.on-brand{background:var(--brand)}.split.on-dark{background:var(--dark)}.split.on-surface{background:var(--surface)}
@media(max-width:47.99rem){.split.open>img{order:-1;aspect-ratio:3/2}.split.open>.words{padding-top:2rem}}
@media(min-width:60rem){.split{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.split.open{min-height:min(calc(100svh - 7rem),50rem)}.split:not(.open){min-height:34rem}.split>.words{padding-left:max(var(--edge),calc((100vw - var(--wide))/2));padding-right:clamp(2rem,4.5vw,5rem)}.split>img{aspect-ratio:auto;height:100%;contain:size}.split.flip>img{order:-1}.split.flip>.words{padding-left:clamp(2rem,4.5vw,5rem);padding-right:max(var(--edge),calc((100vw - var(--wide))/2))}}

.stack{padding-top:clamp(2.5rem,5vw,4.5rem)}
.stack .wrap{display:grid;gap:1.5rem clamp(2rem,6vw,6rem);margin-bottom:clamp(2rem,4vw,3.5rem)}
.stack .side{display:grid;gap:1.5rem;align-content:end;justify-items:start}
.stack>img{width:100%;height:clamp(17rem,min(38vw,62svh),50rem)}
.stack.inset>img{width:min(100% - 2*var(--edge),var(--wide));margin-inline:auto;border-radius:var(--radius)}
@media(min-width:60rem){.stack .wrap{grid-template-columns:minmax(0,7fr) minmax(0,4fr);align-items:end}}

.frame{overflow:hidden}
.frame .wrap{display:grid;gap:clamp(2rem,4vw,5rem)}
.frame .words{align-content:center;padding-block:clamp(2.5rem,5vw,5.5rem) 0;max-width:none}
.frame img{width:100%;aspect-ratio:1/1;border-radius:var(--radius) var(--radius) 0 0}
.frame.arch img{border-radius:50vw 50vw 0 0}
@media(min-width:60rem){.frame .wrap{grid-template-columns:minmax(0,11fr) minmax(0,9fr);min-height:min(calc(100svh - 6rem),56rem)}.frame .words{padding-bottom:clamp(2.5rem,5vw,5.5rem)}.frame img{aspect-ratio:auto;height:calc(100% - clamp(1.5rem,3vw,3rem));align-self:end;contain:size}}

.trio .wrap{display:grid;gap:clamp(2rem,4vw,4rem);align-items:center;padding-block:clamp(2.5rem,4.5vw,4.5rem)}
.photos{display:grid;grid-template-columns:3fr 2fr;grid-template-rows:1fr 1fr;gap:clamp(.5rem,1vw,1rem);aspect-ratio:6/5}
.photos img{width:100%;height:100%;min-height:0;border-radius:var(--radius);contain:size}
.photos img:first-child{grid-row:span 2}
@media(min-width:60rem){.trio .wrap{grid-template-columns:minmax(0,5fr) minmax(0,6fr)}}

.proof{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:1.25rem var(--gap)}
.proof li{padding-left:1rem;border-left:3px solid var(--accent);line-height:1.4}
.proof b{display:block;font-weight:700}
@media(min-width:60rem){.proof{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}}

.title{display:grid;gap:1rem;max-width:46rem;margin-bottom:clamp(2rem,4vw,3.5rem)}
@media(min-width:60rem){.title.wide{max-width:none;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:clamp(2rem,6vw,6rem);align-items:end}}

.cards,.list,.quotes{display:grid;gap:clamp(1.75rem,3vw,2.5rem) var(--gap)}
.cards>li{display:flex;flex-direction:column;gap:.6rem}
.cards img{width:100%;aspect-ratio:4/3;border-radius:var(--radius);margin-bottom:.6rem}
.cards p,.list p{color:var(--muted)}
.cards.boxed>li{background:var(--background);color:var(--ink);--muted:color-mix(in srgb,var(--ink) 76%,var(--background));border-radius:var(--radius);overflow:hidden;padding-bottom:1.5rem}
.cards.boxed>li>:not(img){padding-inline:1.5rem}
.cards.boxed img{border-radius:0}
.list>li{display:grid;align-content:start;gap:.4rem;padding-top:1.15rem;border-top:2px solid var(--line)}
@media(min-width:40rem){.cards,.list,.quotes{grid-template-columns:repeat(2,minmax(0,1fr))}.cards>li:first-child:nth-last-child(odd){grid-column:1/-1}.cards>li:first-child:nth-last-child(odd) img{aspect-ratio:2/1}.list>li:first-child:nth-last-child(odd){grid-column:1/-1}}
@media(min-width:64rem){
.cards,.list,.quotes{grid-template-columns:repeat(6,minmax(0,1fr))}
.cards>li,.cards>li:first-child:nth-last-child(odd),.list>li,.list>li:first-child:nth-last-child(odd){grid-column:span 2}
.cards>li:first-child:nth-last-child(odd) img{aspect-ratio:4/3}
.cards>li:first-child:nth-last-child(1),.list>li:first-child:nth-last-child(1){grid-column:1/-1}
.cards:has(>:nth-child(2):last-child)>li,.cards:has(>:nth-child(4):last-child)>li,.list:has(>:nth-child(2):last-child)>li,.list:has(>:nth-child(4):last-child)>li{grid-column:span 3}
.cards:has(>:nth-child(2):last-child) img,.cards:has(>:nth-child(4):last-child) img{aspect-ratio:3/2}
.cards:has(>:nth-child(5):last-child)>li:nth-child(-n+2),.cards:has(>:nth-child(8):last-child)>li:nth-child(-n+2),.list:has(>:nth-child(5):last-child)>li:nth-child(-n+2),.list:has(>:nth-child(8):last-child)>li:nth-child(-n+2){grid-column:span 3}
.cards:has(>:nth-child(5):last-child)>li:nth-child(-n+2) img,.cards:has(>:nth-child(8):last-child)>li:nth-child(-n+2) img{aspect-ratio:2/1}
.cards:has(>:nth-child(7):last-child)>li:nth-child(-n+4),.list:has(>:nth-child(7):last-child)>li:nth-child(-n+4){grid-column:span 3}
.cards:has(>:nth-child(7):last-child)>li:nth-child(-n+4) img{aspect-ratio:2/1}
}

.beside{display:grid;gap:clamp(2rem,5vw,5.5rem)}
.beside>figure{display:grid;gap:.75rem;grid-template-rows:minmax(0,1fr) auto}
.beside>figure img{width:100%;aspect-ratio:5/4;border-radius:var(--radius)}
.beside>div{align-self:center;display:grid;gap:1.35rem;justify-items:start}
.beside .list,.beside .faq{width:100%}
.beside .list{grid-template-columns:minmax(0,1fr);gap:1.15rem}
.beside .list>li,.beside .list>li:first-child:nth-last-child(odd){grid-column:auto!important}
@media(max-width:59.99rem){.beside>div:has(>:is(h2,.title,.label):first-child){order:-1}}
@media(min-width:60rem){.beside{grid-template-columns:minmax(0,1fr) minmax(0,1fr)}.beside.flip>figure{order:2}.beside.text{grid-template-columns:minmax(0,5fr) minmax(0,7fr)}.beside>figure{min-height:min(38rem,70svh)}.beside>figure img{aspect-ratio:auto;height:100%;contain:size}}
@media(min-width:40rem) and (max-width:59.99rem){.beside .list{grid-template-columns:repeat(2,minmax(0,1fr));gap:1.15rem var(--gap)}}

.slider{display:grid;gap:.65rem;min-width:0;width:100%;max-width:62rem}
.slider .stage{display:grid}
.slider .stage>figure{grid-area:1/1;display:flex;flex-direction:column;gap:.5rem;min-width:0;margin:0;opacity:0;visibility:hidden;transition:opacity .35s,visibility .35s}
.slider:has(.thumbs>label:nth-child(1) :checked) .stage>figure:nth-child(1),.slider:has(.thumbs>label:nth-child(2) :checked) .stage>figure:nth-child(2),.slider:has(.thumbs>label:nth-child(3) :checked) .stage>figure:nth-child(3),.slider:has(.thumbs>label:nth-child(4) :checked) .stage>figure:nth-child(4),.slider:has(.thumbs>label:nth-child(5) :checked) .stage>figure:nth-child(5),.slider:has(.thumbs>label:nth-child(6) :checked) .stage>figure:nth-child(6),.slider:has(.thumbs>label:nth-child(7) :checked) .stage>figure:nth-child(7),.slider:has(.thumbs>label:nth-child(8) :checked) .stage>figure:nth-child(8){opacity:1;visibility:visible}
.slider .stage img{width:100%;aspect-ratio:3/2;object-fit:cover;border-radius:var(--radius)}
.slider .thumbs{display:flex;gap:.5rem}
.slider .thumbs>label{position:relative;flex:1 1 0;max-width:7.5rem;overflow:hidden;border-radius:calc(var(--radius)/2);cursor:pointer;opacity:.85;transition:opacity .2s}
.slider .thumbs>label:hover{opacity:1}
.slider .thumbs>label:has(:checked){opacity:1;outline:3px solid var(--accent);outline-offset:-3px}
.slider .thumbs>label:has(:focus-visible){opacity:1;outline:3px solid currentColor;outline-offset:2px}
.slider .thumbs input{position:absolute;inset:0;width:100%;height:100%;margin:0;opacity:0;cursor:pointer}
.slider .thumbs img{display:block;width:100%;aspect-ratio:4/3;object-fit:cover;border-radius:0}
.beside>div.slider{display:grid;gap:.65rem;align-self:center;justify-items:stretch}.beside>.slider .stage img{aspect-ratio:5/4}
@media(min-width:60rem){.beside.flip>.slider{order:2}.wrap:not(.beside)>.slider .stage img{aspect-ratio:16/9}}
.gallery{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(.5rem,1.1vw,1rem)}
.gallery figure{display:flex;flex-direction:column;gap:.5rem;min-width:0}
.gallery img{width:100%;aspect-ratio:4/3;border-radius:var(--radius)}
.gallery figcaption,figcaption{font-size:.9375rem;line-height:1.4;color:var(--muted)}
.gallery figure:first-child:nth-last-child(odd){grid-column:1/-1}
@media(min-width:60rem){
.gallery{grid-template-columns:repeat(12,minmax(0,1fr))}
.gallery figure,.gallery figure:first-child:nth-last-child(odd){grid-column:span 4}
.gallery:has(>:nth-child(4):last-child) figure,.gallery:has(>:nth-child(2):last-child) figure{grid-column:span 6}
.gallery:has(>:nth-child(8):last-child) figure{grid-column:span 3}
.gallery:has(>:nth-child(5):last-child) figure:nth-child(-n+2){grid-column:span 6}
.gallery:has(>:nth-child(7):last-child) figure:nth-child(n+4){grid-column:span 3}
}

.tiles{display:grid;gap:clamp(.75rem,1.2vw,1.25rem)}
.tiles>li{display:flex;flex-direction:column;justify-content:flex-end;gap:.4rem;min-height:8.5rem;padding:clamp(1.25rem,1.8vw,1.75rem);border-radius:var(--radius);overflow:hidden}
.tiles>li:not([class]){background:var(--surface);color:var(--ink);--muted:color-mix(in srgb,var(--ink) 76%,var(--background))}
:is(.on-surface,.on-brand,.on-dark,.on-accent) .tiles>li:not([class]){background:var(--background)}
.wrap>:is(.steps,.tiles,.cards,.list,.facts,.quotes,.gallery,.slider,.timetable,.faq,.towns,.details,.team,.projects)+:not([class*="wrap"]),.beside>div>:is(.steps,.list,.facts,.faq,.towns,.details)+*{margin-top:clamp(1.75rem,3vw,2.75rem)}
.part:not(.close)>.wrap:not(.beside)>h2:not(:last-child){margin-bottom:clamp(1.75rem,3vw,2.75rem)}
.tiles h3{font-size:clamp(1.375rem,1.15rem + .9vw,2rem);line-height:1.05}
.tiles p{color:var(--muted);line-height:1.4}
.tiles img{flex:1;width:calc(100% + 2*clamp(1.25rem,1.8vw,1.75rem));max-width:none;margin:calc(-1*clamp(1.25rem,1.8vw,1.75rem)) calc(-1*clamp(1.25rem,1.8vw,1.75rem)) .75rem;min-height:15rem;height:15rem}
@media(min-width:40rem){.tiles>li{min-height:11rem}.tiles{grid-template-columns:repeat(2,minmax(0,1fr))}.tiles>li:first-child{grid-column:1/-1}.tiles>li:first-child img{height:22rem}.tiles>li:last-child:nth-child(even){grid-column:1/-1}}
@media(min-width:64rem){.tiles{grid-template-columns:repeat(4,minmax(0,1fr));grid-auto-rows:minmax(15rem,auto)}.tiles>li:first-child{grid-column:span 2;grid-row:span 2}.tiles>li:first-child img{height:auto;min-height:0;contain:size}.tiles>li:last-child:nth-child(even){grid-column:auto}.tiles:has(>:nth-child(4):last-child)>li:last-child,.tiles:has(>:nth-child(8):last-child)>li:last-child{grid-column:span 2}.tiles:has(>:nth-child(6):last-child){grid-template-rows:auto auto minmax(7rem,auto);grid-auto-rows:auto}.tiles:has(>:nth-child(6):last-child)>li:not(:first-child){min-height:15rem}.tiles:has(>:nth-child(6):last-child)>li:last-child{grid-column:1/-1;min-height:7rem}.tiles:has(>:nth-child(7):last-child)>li:nth-child(n+6){grid-column:span 2}}

.tiles:not(:has(img)){display:flex;flex-wrap:wrap}
.tiles:not(:has(img))>li{flex:1 1 100%}
@media(min-width:40rem){.tiles:not(:has(img))>li{flex-basis:calc(50% - 1.25rem)}}
@media(min-width:64rem){.tiles:not(:has(img))>li{flex-basis:calc(25% - 1.25rem);min-height:13rem}.tiles:not(:has(img)):has(>:nth-child(5):last-child,>:nth-child(6):last-child)>li{flex-basis:calc(33% - 1.25rem)}}

.steps{display:grid;gap:2rem var(--gap);counter-reset:step}
.steps>li{counter-increment:step;display:grid;grid-template-columns:3.25rem minmax(0,1fr);gap:.35rem 1rem;align-content:start}
.steps>li::before{content:counter(step);grid-row:span 2;display:grid;place-items:center;width:3.25rem;height:3.25rem;border-radius:min(var(--radius),50%);background:var(--accent);color:var(--on-accent);font-family:var(--display);font-weight:var(--display-weight);font-size:1.375rem;line-height:1}
.steps h3{align-self:center;min-height:0}
.steps p{grid-column:2;color:var(--muted)}
@media(min-width:60rem){.steps{grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}.steps>li{grid-template-columns:minmax(0,1fr);gap:.9rem}.steps>li::before{grid-row:auto}.steps p{grid-column:1}}

.timetable{width:100%;overflow-x:auto;scrollbar-width:thin}
.timetable table{width:100%;min-width:38rem;border-collapse:collapse;text-align:left;font-variant-numeric:tabular-nums}
.timetable caption{caption-side:top;text-align:left;padding-bottom:.75rem;font-weight:700}
.timetable th,.timetable td{padding:.8rem .9rem;border-bottom:1px solid color-mix(in srgb,currentColor 16%,transparent);vertical-align:top;line-height:1.35}
.timetable thead th{font-size:.8125rem;letter-spacing:.06em;text-transform:uppercase;color:var(--muted);border-bottom:2px solid currentColor;white-space:nowrap}
.timetable tbody th{font-weight:700;min-width:11rem}
.timetable td:empty::before{content:"\\2013";opacity:.3}
.timetable tbody tr:hover{background:color-mix(in srgb,currentColor 5%,transparent)}
.timetable td{white-space:nowrap}
.timetable td.note{white-space:normal;min-width:14rem}
.timetable+p{margin-top:1rem;font-size:.9375rem;color:var(--muted)}
@media(min-width:64rem){.timetable table:has(thead th:nth-child(6)){table-layout:fixed}.timetable table:has(thead th:nth-child(6)) thead th:first-child{width:24%}.timetable table:has(thead th:nth-child(6)) :is(td,td.note){white-space:normal;min-width:0}}
@media(max-width:63.99rem){.timetable{overflow:visible}.timetable table{min-width:0}.timetable table,.timetable tbody,.timetable tr,.timetable tbody th{display:block}.timetable thead{display:none}.timetable tr{padding-block:.9rem;border-bottom:1px solid color-mix(in srgb,currentColor 16%,transparent)}.timetable tbody tr:hover{background:none}.timetable tbody th{min-width:0;padding:0 0 .3rem;border:0;font-size:1.0625rem}.timetable td,.timetable td.note{display:flex;justify-content:space-between;gap:1.25rem;min-width:0;padding:.2rem 0;border:0;white-space:normal}.timetable td[data-label]::before{content:attr(data-label);flex:none;color:var(--muted)}.timetable td:empty{display:none}}
.ticks{display:flex;flex-wrap:wrap;gap:.5rem 1.5rem;font-size:.9375rem;font-weight:600;line-height:1.35}
.ticks li,.badges li{display:flex;align-items:center;gap:.6rem}
.ticks li::before,.badges li::before{content:"";flex:none;width:.42em;height:.8em;margin:0 .2em .2em .25em;border:solid currentColor;border-width:0 .17em .17em 0;transform:rotate(45deg)}
.rated{display:flex;flex-wrap:wrap;align-items:center;gap:.5rem 1.75rem;font-size:.9375rem;line-height:1.35}
.rated li{display:flex;flex-wrap:wrap;align-items:center;gap:.15rem .5rem}
.rated b{font-size:1.125rem}
.rated li[data-stars]::before{content:"\\2605\\2605\\2605\\2605\\2605";color:#f5a700;font-family:system-ui,sans-serif;font-size:1.05em;letter-spacing:.08em}
.offer{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:center;gap:.4rem 1.25rem;max-width:34rem;padding:1.25rem 1.5rem;background:var(--background);color:var(--ink);--muted:color-mix(in srgb,var(--ink) 76%,var(--background));border:2px solid var(--accent);border-radius:var(--radius);box-shadow:0 .6rem 1.75rem color-mix(in srgb,var(--ink) 12%,transparent)}
.offer .offer-tag{grid-column:1/-1;font-size:.8125rem;font-weight:700;letter-spacing:.08em;text-transform:uppercase;color:var(--muted)}
.offer .offer-price{color:var(--ink);font-family:var(--display);font-weight:var(--display-weight);letter-spacing:var(--display-tracking);font-size:clamp(2.75rem,2rem + 3.2vw,4.5rem);line-height:.95;white-space:nowrap}
.offer h3{font-size:clamp(1.125rem,1.05rem + .35vw,1.375rem)}
.offer p{color:var(--muted);font-size:.9375rem;line-height:1.45}
.offer .ticks{grid-column:1/-1;margin-top:.5rem;padding-top:.9rem;border-top:1px solid var(--line);font-size:.875rem}
@media(max-width:29.99rem){.offer{grid-template-columns:minmax(0,1fr)}}
.badges .wrap{display:flex;flex-wrap:wrap;justify-content:space-between;gap:.75rem 2rem;padding-block:1.15rem}
.badges li{font-size:.875rem;font-weight:700;letter-spacing:.06em;text-transform:uppercase;line-height:1.3}
@media(max-width:47.99rem){.badges .wrap{display:grid;grid-template-columns:repeat(2,minmax(0,1fr))}.badges li{font-size:.75rem}}
.words>:is(.offer,.rated,.ticks){margin-top:1.5rem}
.label{display:flex;align-items:center;gap:.75rem;font-family:var(--text);font-size:.8125rem;font-weight:700;letter-spacing:.12em;text-transform:uppercase;line-height:1.3;color:var(--muted)}
.label::before{content:"";flex:none;width:1.75rem;height:2px;background:var(--accent)}
.label span{color:var(--accent)}
.on-accent .label::before{background:currentColor}
.on-accent .label span{color:inherit}
.words>.label{margin-bottom:1rem}
.team{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(1.5rem,3vw,2.5rem) var(--gap)}
.team>li{display:grid;align-content:start;gap:.2rem}
.team img{width:100%;aspect-ratio:4/5;object-position:50% 20%;border-radius:var(--radius);margin-bottom:.75rem}
.team h3{font-size:clamp(1.125rem,1.05rem + .3vw,1.3125rem)}
.team p{color:var(--muted);font-size:.9375rem;line-height:1.4}
@media(min-width:48rem){.team{grid-template-columns:repeat(3,minmax(0,1fr))}.team:has(>:nth-child(4)){grid-template-columns:repeat(4,minmax(0,1fr))}}
.projects{display:grid;gap:clamp(2.5rem,5vw,4.5rem)}
.projects>li{display:grid;gap:1.25rem var(--gap);align-items:end}
.projects img{width:100%;aspect-ratio:3/2;border-radius:var(--radius)}
.projects>li>div{display:grid;gap:.6rem}
.projects p{color:var(--muted)}
.projects dl{display:grid;margin-top:.5rem}
.projects dl>div{display:flex;justify-content:space-between;gap:1.5rem;padding-block:.7rem;border-top:1px solid var(--line);font-size:.9375rem}
.projects dt{color:var(--muted)}
.projects dd{font-weight:700;text-align:right}
@media(min-width:56rem){.projects>li{grid-template-columns:minmax(0,3fr) minmax(0,2fr)}.projects>li:nth-child(even)>img{order:2}}
.ticker{display:flex;overflow:hidden;padding-block:1rem;font-family:var(--display);font-weight:var(--display-weight);text-transform:var(--display-case);letter-spacing:var(--display-tracking);font-size:clamp(1.25rem,1rem + 1.2vw,2rem);line-height:1.1;white-space:nowrap}
.ticker ul{display:flex;flex:none;min-width:100%;justify-content:space-around}
.ticker li{display:flex;align-items:center}
.ticker li::after{content:"";width:.35em;height:.35em;margin-inline:1.25em;border-radius:50%;background:currentColor;opacity:.6}
@media(prefers-reduced-motion:no-preference){.ticker ul{animation:ticker 40s linear infinite}@keyframes ticker{to{translate:-100% 0}}}
.foot-big{overflow:hidden;margin-top:clamp(2rem,4vw,3.5rem);font-family:var(--display);font-weight:var(--display-weight);text-transform:var(--display-case);letter-spacing:var(--display-tracking);font-size:calc(100vw / (var(--letters,8) * .56));line-height:.78;text-align:center;white-space:nowrap;opacity:.14;user-select:none}
.foot:has(.foot-big){padding-bottom:0}
.facts{display:grid;gap:1.75rem var(--gap)}
.facts>div{display:flex;flex-direction:column;gap:.4rem;padding-top:1.15rem;border-top:2px solid var(--line)}
.facts dt{order:2;color:var(--muted);line-height:1.4}
.facts dd{font-family:var(--display);font-weight:var(--display-weight);letter-spacing:var(--display-tracking);text-transform:var(--display-case);font-size:clamp(2rem,1.5rem + 2vw,3.25rem);line-height:1}
@media(min-width:40rem){.facts{grid-template-columns:repeat(2,minmax(0,1fr))}}
@media(min-width:60rem){.facts{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr)}}

.quotes>figure{display:grid;align-content:space-between;gap:1.25rem;padding:clamp(1.5rem,2.5vw,2.25rem);background:var(--surface);color:var(--ink);--muted:color-mix(in srgb,var(--ink) 76%,var(--surface));border-radius:var(--radius)}
.on-surface .quotes>figure{background:var(--background)}
.quotes>figure:first-child:nth-last-child(odd){grid-column:1/-1}
@media(min-width:64rem){.quotes>figure,.quotes>figure:first-child:nth-last-child(odd){grid-column:span 2}.quotes:has(>:nth-child(2):last-child)>figure{grid-column:span 3}}
.quotes>figure[data-stars],.quote[data-stars]{position:relative}
:is(.quotes>figure,.quote)[data-stars]::before{content:"\\2605\\2605\\2605\\2605\\2605";color:#f5a700;font-family:system-ui,sans-serif;font-size:1.15rem;line-height:1;letter-spacing:.1em}
.quotes figcaption,.quote figcaption{display:grid;gap:.1rem;font-weight:700;line-height:1.35}
:is(.quotes,.quote) figcaption span{font-weight:400;font-size:.875rem;color:var(--muted)}
.quote{display:grid;gap:1.5rem;max-width:56rem}
.quote blockquote{font-family:var(--display);font-weight:var(--display-weight);letter-spacing:calc(var(--display-tracking) / 2);font-size:clamp(1.5rem,1.2rem + 1.7vw,2.5rem);line-height:1.25;text-wrap:pretty}

.contact{display:grid;gap:clamp(2rem,5vw,5rem)}
@media(min-width:56rem){.contact{grid-template-columns:minmax(0,1fr) minmax(0,1fr);align-items:start}}
.contact>div>*+*{margin-top:1.25rem}
.form{display:grid;gap:1.1rem;width:100%;max-width:36rem}
.form label{display:grid;gap:.4rem;font-weight:600;font-size:1rem}
.form :is(input,textarea){width:100%;min-height:3.25rem;padding:.8rem 1rem;border:1.5px solid color-mix(in srgb,currentColor 35%,transparent);border-radius:min(var(--radius),.75rem);background:#fff;color:#171a18;font:inherit;font-weight:400}
.form textarea{min-height:9rem;resize:vertical}
.form :is(input,textarea):focus-visible{outline:3px solid var(--accent);outline-offset:2px}
.form .button{justify-self:start;font:inherit;font-weight:600;cursor:pointer}
.details{display:grid;width:100%}
.details>div{display:grid;gap:.1rem 1.5rem;padding-block:1rem;border-top:1px solid var(--line)}
.details dt{font-weight:700}
.details dd{color:var(--muted)}
@media(min-width:30rem){.details>div{grid-template-columns:9rem minmax(0,1fr)}}
.towns{columns:2;column-gap:2rem;width:100%}
.towns li{padding-block:.35rem;break-inside:avoid}
@media(min-width:40rem){.towns{columns:3}}
.wrap>.towns{columns:auto;display:flex;flex-wrap:wrap;justify-content:center;gap:.65rem .75rem;max-width:54rem;margin-inline:auto}
.wrap>.towns li{padding:.55rem 1.2rem;border:1.5px solid color-mix(in srgb,currentColor 28%,transparent);border-radius:999px;font-weight:600}
.wrap:has(>.towns)>:is(.title,h2,p){text-align:center;margin-inline:auto;justify-items:center}
.faq details{border-top:1px solid var(--line)}
.faq details:last-child{border-bottom:1px solid var(--line)}
.faq summary{display:flex;justify-content:space-between;align-items:center;gap:1.5rem;padding-block:1.15rem;font-weight:600;font-size:1.125rem;line-height:1.35;cursor:pointer;list-style:none}
.faq summary::-webkit-details-marker{display:none}
.faq summary::after{content:"";flex:none;width:.6rem;height:.6rem;margin-right:.25rem;border:solid currentColor;border-width:0 2px 2px 0;transform:rotate(45deg) translate(-.15rem,-.15rem)}
.faq details[open] summary::after{transform:rotate(225deg)}
.faq details p{padding-bottom:1.25rem;color:var(--muted);max-width:42rem}

.stack.center .wrap{grid-template-columns:minmax(0,1fr);justify-items:center;text-align:center}
.stack.center .side{justify-items:center}
.stack.center h1{max-width:20ch}
.stack.center .lead{margin-inline:auto}
.stack.center .actions{justify-content:center}
.band{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:clamp(.25rem,.5vw,.5rem)}
.band img{width:100%;height:100%;aspect-ratio:1/1;min-height:0}
.band img:first-child:nth-last-child(odd){grid-column:1/-1;aspect-ratio:16/10}
@media(min-width:48rem){.band{grid-template-columns:none;grid-auto-flow:column;grid-auto-columns:minmax(0,1fr);height:clamp(18rem,34vw,40rem)}.band img,.band img:first-child:nth-last-child(odd){grid-column:auto;aspect-ratio:auto;contain:size}}
.statement{font-family:var(--display);font-weight:var(--display-weight);text-transform:var(--display-case);letter-spacing:var(--display-tracking);font-size:clamp(1.85rem,1.1rem + 3.3vw,4.75rem);line-height:1.08;max-width:24ch;text-wrap:balance}
.statement:not(:last-child){margin-bottom:clamp(1.5rem,2.5vw,2.25rem)}

[data-top=brand] .top{background:var(--brand);color:var(--on-brand);border-bottom-color:transparent}
[data-top=dark] .top{background:var(--dark);color:var(--on-dark);border-bottom-color:transparent}
[data-top=brand] .menu>:not(summary){background:var(--brand)}
[data-top=dark] .menu>:not(summary){background:var(--dark)}
[data-top=brand] .top .button{background:var(--on-brand);border-color:var(--on-brand);color:var(--brand)}
[data-top=dark] .top .button{background:var(--on-dark);border-color:var(--on-dark);color:var(--dark)}
@media(min-width:64rem){[data-header=center] .top .wrap{display:grid;grid-template-columns:minmax(0,1fr) auto minmax(0,1fr);gap:.35rem 1.5rem;padding-block:.9rem .2rem}[data-header=center] .name{grid-column:2;margin:0;text-align:center;font-size:clamp(1.5rem,1.1rem + 1vw,2.125rem)}[data-header=center] .name img{object-position:center;margin-inline:auto}[data-header=center] .top .button{grid-column:3;grid-row:1;justify-self:end}[data-header=center] .links{grid-column:1/-1;grid-row:2;justify-content:center;padding-block:.55rem;border-top:1px solid var(--line)}}

[data-heads=center] .title,[data-heads=center] .part:not(.close)>.wrap:not(.beside)>h2,[data-heads=center] .statement{margin-inline:auto;text-align:center;justify-items:center}
[data-heads=center] .title .lead{margin-inline:auto}
[data-heads=center] .title.wide{grid-template-columns:minmax(0,1fr);max-width:46rem}
[data-heads=center] .close .wrap{grid-template-columns:minmax(0,1fr);justify-items:center;text-align:center}
[data-heads=center] .close .wrap>.actions{grid-column:1;grid-row:auto;justify-content:center}
@media(min-width:64rem){
[data-heads=aside] .part:is([data-pattern=list],[data-pattern=steps],[data-pattern=faq],[data-pattern=facts],[data-pattern=quotes],[data-pattern=quote],[data-pattern=details],[data-pattern=towns],[data-pattern=statement])>.wrap:not(.beside):has(>:is(h2,.title):first-child){display:grid;grid-template-columns:minmax(0,4fr) minmax(0,8fr);gap:0 clamp(2rem,5vw,5.5rem);align-items:start}
[data-heads=aside] .part:is([data-pattern=list],[data-pattern=steps],[data-pattern=faq],[data-pattern=facts],[data-pattern=quotes],[data-pattern=quote],[data-pattern=details],[data-pattern=towns],[data-pattern=statement])>.wrap:not(.beside):has(>:is(h2,.title):first-child)>:first-child{grid-column:1;grid-row:1/span 6;margin-bottom:0}
[data-heads=aside] .part:is([data-pattern=list],[data-pattern=steps],[data-pattern=faq],[data-pattern=facts],[data-pattern=quotes],[data-pattern=quote],[data-pattern=details],[data-pattern=towns],[data-pattern=statement])>.wrap:not(.beside):has(>:is(h2,.title):first-child)>:not(:first-child){grid-column:2;min-width:0}
[data-heads=aside] .part>.wrap>.title.wide{grid-template-columns:minmax(0,1fr)}
[data-heads=aside] .part>.wrap:not(.beside)>.list{grid-template-columns:repeat(2,minmax(0,1fr))}
[data-heads=aside] .part>.wrap:not(.beside)>.list>li{grid-column:auto!important}
[data-heads=aside] .part>.wrap:not(.beside)>.steps{grid-auto-flow:row;grid-auto-columns:auto}
[data-heads=aside] .part>.wrap:not(.beside)>.steps>li{grid-template-columns:3.25rem minmax(0,1fr);gap:.35rem 1rem}
[data-heads=aside] .part>.wrap:not(.beside)>.steps>li::before{grid-row:span 2}
[data-heads=aside] .part>.wrap:not(.beside)>.steps p{grid-column:2}
[data-heads=aside] .part>.wrap:not(.beside)>.quotes>figure{grid-column:span 3!important}
[data-heads=aside] .part>.wrap:not(.beside)>.facts dd{font-size:clamp(2rem,1.2rem + 1.4vw,2.75rem)}
}
[data-rhythm=airy]{--section:clamp(4.5rem,10vw,10rem)}
[data-rhythm=tight]{--section:clamp(3rem,5vw,4.75rem);--gap:clamp(1rem,1.6vw,1.5rem)}
[data-lines=hair] .part:not(.on-surface,.on-brand,.on-dark,.on-accent)+.part:not(.on-surface,.on-brand,.on-dark,.on-accent){border-top:1px solid var(--line)}
[data-lines=bars] .part:not(.close)>.wrap>h2:first-child,[data-lines=bars] .beside>div>h2:first-child,[data-lines=bars] .title{padding-top:1.1rem;border-top:.375rem solid currentColor}
[data-photos=mono] main img{filter:grayscale(1) contrast(1.06)}
[data-photos=matted] :is(.beside>figure,.gallery figure,.cards:not(.boxed)>li,.photos) img,[data-photos=matted] .stack.inset>img{padding:clamp(.375rem,.6vw,.625rem);background:#fff;border:1px solid var(--line)}
[data-buttons=caps] .button{text-transform:uppercase;letter-spacing:.07em;font-size:.875em}
[data-buttons=arrow] .button:not(.quiet)::after{content:"\\2192";font-family:system-ui,sans-serif;line-height:1}
@media(prefers-reduced-motion:no-preference){
@keyframes rise{from{opacity:0;translate:0 1.25rem}}
[data-motion=rise] :is(.over,.split,.frame,.trio).open .words>*,[data-motion=rise] :is(.frame,.trio) .words>*,[data-motion=rise] .stack h1,[data-motion=rise] .stack .side{animation:rise .7s cubic-bezier(.2,.7,.2,1) both}
[data-motion=rise] .words>:nth-child(2),[data-motion=rise] .stack .side{animation-delay:.08s}
[data-motion=rise] .words>:nth-child(3){animation-delay:.16s}
@supports(animation-timeline:view()){[data-motion=rise] .part>.wrap>*{animation:rise linear both;animation-timeline:view();animation-range:entry 0% entry 35%}}
}

.close .wrap{display:grid;gap:1.75rem;justify-items:start}
.close .big{font-size:clamp(2.1rem,1.4rem + 3vw,4rem);max-width:20ch}
.foot{padding-block:clamp(3.5rem,6vw,5.5rem) clamp(1.5rem,3vw,2.5rem);font-size:1rem;line-height:1.55}
.foot .wrap{display:grid;gap:2.5rem var(--gap)}
.foot a:not(.button){display:inline-block;padding-block:.3rem;text-decoration:none}
.foot a:not(.button):hover{text-decoration:underline}
.foot h3{margin-bottom:.75rem;font-family:var(--text);font-size:.8125rem;font-weight:700;letter-spacing:.09em;text-transform:uppercase;color:var(--muted)}
.foot nav{display:grid;justify-items:start;align-content:start}
.foot-name{display:grid;gap:.85rem;justify-items:start;align-content:start;max-width:26rem}
.foot-name .big{font-size:clamp(1.5rem,1.25rem + 1vw,2.125rem);line-height:1.1}
.foot-name>p:not(.big){color:var(--muted)}
.foot-end{grid-column:1/-1;display:flex;flex-wrap:wrap;justify-content:space-between;gap:.5rem 2rem;padding-top:1.5rem;border-top:1px solid color-mix(in srgb,currentColor 18%,transparent);font-size:.875rem;color:var(--muted)}
@media(min-width:40rem){.foot .wrap{grid-template-columns:repeat(2,minmax(0,1fr))}.foot-name{grid-column:1/-1}}
@media(min-width:64rem){.foot .wrap{grid-template-columns:minmax(0,2.2fr) repeat(3,minmax(0,1fr))}.foot .wrap:not(:has(.foot-name)){grid-template-columns:2fr 1fr 1fr}.foot-name{grid-column:auto}}
${CALLBAR}
@media(prefers-reduced-motion:no-preference){.cards img,.gallery img{transition:scale .5s cubic-bezier(.2,.7,.2,1)}.cards>li:has(a):hover img{scale:1.015}}
@media(prefers-reduced-motion:reduce){html{scroll-behavior:auto}}
}`;

export const KIT = `<style data-kit>${CSS.replace(/\n+/g, "\n").trim()}</style>`;

/** Puts the layouts into a page Claude wrote. They go first, so the page's own styles come after. */
export const withKit = (html: string) =>
  /<style\b[^>]*\bdata-kit\b/i.test(html) ? html : html.replace(/<head\b[^>]*>/i, (tag) => `${tag}${KIT}`);
/** The page as Claude wrote it. The layouts are the same every time, so it does not need to read them. */
export const withoutKit = (html: string) => html.replace(/<style\b[^>]*\bdata-kit\b[^>]*>[\s\S]*?<\/style>/i, "");

/** What each layout is for and the markup it expects. */
export const KIT_GUIDE = `PAGE FRAME, in this order
- Optional first line: <div class="strip"><div class="wrap"><span>Family-owned in Moraga since 2002</span><span>Open every day</span></div></div> A phone shows only the first of the two, so put first the one a visitor on a phone needs most, such as emergency service or opening hours.
- A phone number never breaks over two lines: inside a longer button or sentence, write it as <span class="nowrap">(925) 555-0100</span>.
- <header class="top"><div class="wrap"><a class="name" href="#top">Name or <img src="image-N" alt="Name"></a><nav class="links" aria-label="Main">three to five links</nav><a class="button" href="tel:...">(555) 555-0100</a><details class="menu"><summary>Menu</summary><nav aria-label="Phone menu">the same links</nav></details></div></header>
- <main id="top"> with the sections, then the footer, always in this shape: <footer class="foot on-dark" data-section="footer"><div class="wrap"><div class="foot-name"><p class="big">Their name</p><p>One plain line on what they do and where</p><a class="button" href="tel:...">Call ...</a></div><div><h3>Visit</h3><p>address on two lines</p><p>hours, if known</p></div><div><h3>Contact</h3><p><a href="tel:...">phone</a></p><p><a href="mailto:...">email</a></p></div><nav><h3>On this page</h3><a href="#...">...</a>...</nav><p class="foot-end"><span>© year and their name</span><span>license or credential, if known</span></p></div></footer>. Leave out a column that would be empty. No fax numbers
- <div class="callbar"><a class="button" href="tel:...">Call</a> and at most one more</div>, shown on phones only

OPENINGS, choose one. The h1 is always inside .words or .stack
- over: words on one large, sharp, landscape photo with a calm side. <section class="over open" data-section="opening" data-pattern="over"><img src="image-N" alt="..."><div class="wrap"><div class="words"><h1>...</h1><p class="lead">...</p><div class="actions"><a class="button">...</a><a class="button quiet">...</a></div></div></div></section>. Add "right" when the calm side is on the right, "middle" to center the words from top to bottom. Phones show the photo above the words
- split: words on one half, a photo filling the other half to the edge of the screen. Phones show the photo above the words, cut to a wide frame. Best for portraits and photos of medium size. <section class="split open"><div class="words">...</div><img ...></section>. Add on-brand, on-dark or on-surface for a colored half
- stack: a very large headline over the full width, then a wide photo. Best for buildings, landscapes and interiors. <section class="stack"><div class="wrap"><h1>...</h1><div class="side"><p class="lead">...</p><div class="actions">...</div></div></div><img ...></section>. Add "inset" to keep the photo inside the margins, and "center" to put the headline, the line and the buttons in the middle
- frame: a field of solid color with huge words, and a photo standing on its lower edge. The boldest opening. Suits an upright photo of a person or an object from about 600 pixels wide. <section class="frame on-brand"><div class="wrap"><div class="words">...</div><img ...></div></section>. Use on-brand, on-dark or on-surface. "arch" rounds the top of the photo. Use it only when the subject leaves room in the upper corners
- trio: words beside three photos. Best when the work sells itself or the photos are small. <section class="trio"><div class="wrap"><div class="words">...</div><div class="photos"><img><img><img></div></div></section>

SECTIONS. Each is <section class="part" id="..." data-section="..." data-pattern="..."><div class="wrap">...</div></section>. Add on-surface, on-brand or on-dark to change the ground
- title: <div class="title"><h2>...</h2><p class="lead">optional</p></div> before the content. "title wide" puts the two side by side
- proof: two to four short true facts, right after the opening, in a part with the extra class snug. <ul class="proof"><li><b>Licensed and insured</b> Contractor 123456</li>...</ul>. The words after the bold part explain that same fact: "Family-owned" is followed by who owns it or since when, never by an address or anything else unrelated. A fact with nothing to add stands alone
- cards: three to eight services with a photo each. <ul class="cards"><li><img><h3>...</h3><p>one line</p></li>...</ul>. "cards boxed" gives each a white box on a colored ground. Use it only when every card has a photo
- tiles: four to eight services or facts as blocks of color, the first one large and with a photo, which is cut to a wide frame, so it has to be landscape. Lively. Without any photo the tiles are all the same size. <ul class="tiles"><li class="on-dark"><img ...><h3>...</h3><p>one line</p></li><li class="on-brand"><h3>...</h3><p>...</p></li><li class="on-accent">...</li><li>...</li></ul>. Use at most two grounds besides the photo tile, such as no class with one on-brand tile, so it reads as one calm set and not a patchwork
- list: three to nine services without photos. <ul class="list"><li><h3>...</h3><p>one line</p></li>...</ul>
- beside: a photo next to text, a list, questions or details. <div class="wrap beside"><figure><img><figcaption>optional</figcaption></figure><div><h2>...</h2><p>...</p></div></div>. Add "flip" for the photo on the right, "text" for a narrower photo
- split: as in the openings without the class open, for a photo that fills half the screen. "flip" puts it on the left. This one has no part or wrap
- gallery: two to nine photos of their own work. <div class="gallery"><figure><img><figcaption>optional</figcaption></figure>...</div>
- slider: three to eight photos shown one at a time, large, with a row of small ones under it to choose from. For finished work where each photo deserves to be seen large, and for showing more photos than a grid has room for. Every photo at least 900 pixels wide, and the first one is the best. It goes inside the wrap like every other layout, and works best in beside in place of the figure, next to a list of services or a few sentences. <div class="slider"><div class="stage"><figure><img><figcaption>optional</figcaption></figure>...</div><div class="thumbs"><label><input type="radio" name="one name for this slider" checked aria-label="what the photo shows"><img alt=""></label>...</div></div>. The small ones repeat the same photos in the same order, one label for each figure, and only the first input is checked
- timetable: a class schedule, opening hours by day, a price list or a menu, in full, when their own site states it. Rows are the classes or items and columns the days or prices, copied exactly, every row of it. <div class="timetable"><table><thead><tr><th>Class</th><th>Mon</th>...</tr></thead><tbody><tr><th>Adult boxing</th><td data-label="Mon">6:30 PM</td><td data-label="Tue"></td>...</tr>...</tbody></table></div>, with one small line under it for a condition their site states. Leave a cell empty where there is nothing. Every td carries data-label with the heading of its column: on a phone and a tablet the table becomes a list, each row a block with its filled cells under it, and the label says which is which. A cell stays on one line, so a cell that holds a sentence gets class="note". Never rebuild a timetable as a list by hand to make it fit a phone
- over: a wide photo with one sentence on it, as in the openings without the class open, with h2 instead of h1
- band: three to five sharp photos, each at least 700 pixels wide, side by side from one edge of the screen to the other, with no words. A strong break between two quiet sections. Each is cut close to a square, so the subject has to be near the middle. <section class="band" data-section="..." data-pattern="band"><img ...><img ...><img ...></section>. This one has no part or wrap
- statement: one true sentence about them, set very large, with nothing else or one line and a link under it. <p class="statement">...</p>
- steps: three or four real steps. <ol class="steps"><li><h3>...</h3><p>...</p></li>...</ol>
- facts: two to four large figures or short words. <dl class="facts"><div><dt>years in masonry</dt><dd>43</dd></div>...</dl>
- quotes: two or three real reviews as cards. <div class="quotes"><figure data-stars><blockquote>...</blockquote><figcaption>Name<span>Google review, Concord</span></figcaption></figure>...</div>. data-stars draws five stars above the words: only on a review their site shows as five stars. The span under the name is where it was left or the town, and only if their site says. A name their site does not give is left out, never made up.
- rated: ratings and marks of trust in one row, for the opening or just under it. <ul class="rated"><li data-stars><b>4.9</b> on Google, 196 reviews</li><li><b>A+</b> with the BBB</li><li>License 1053819</li></ul>. data-stars draws five stars, so put it only on a rating of 4.5 or more. Every number is one their site states.
- ticks: three to five short promises, each with a check mark. <ul class="ticks"><li>Free estimates</li><li>All brands</li></ul>
- offer: one real offer or price from their site, as a card. In the opening under the lead, or beside a service. <div class="offer"><p class="offer-tag">Tune-up</p><p class="offer-price">$99</p><div><h3>AC and furnace tune-up</h3><p>20 points checked, with a written report.</p></div><ul class="ticks"><li>Free estimates</li><li>Financing</li></ul></div>. The tag and the ticks are optional. Never an offer or a price their site does not state, and at most two on a page.
- badges: a slim band of four to six marks of trust between two sections, usually straight after the opening. <section class="badges on-dark" data-section="trust" data-pattern="badges"><ul class="wrap"><li>Licensed and insured</li><li>BBB A+ rated</li><li>Family-owned since 1999</li><li>24-hour emergency service</li></ul></section>. Two or three words each.
- label: a few words in small capitals above a heading, optionally with a number. <p class="label"><span>01</span>Our services</p> as the first thing in a title, or above the h1 in the opening. Use it on every section heading or on none, and number them all or none.
- team: three to eight people with a portrait each, only with photos and names from their own site. <ul class="team"><li><img ...><h3>Name</h3><p>Role</p></li>...</ul>. Each photo is cut to an upright frame, so the face has to be in the upper half.
- projects: two to four finished jobs, each a large photo with its name and a few facts beside it. For builders, remodelers and anyone whose work is the proof. <ul class="projects"><li><img ...><div><h3>Kitchen remodel</h3><p>one line</p><dl><div><dt>Where</dt><dd>Napa</dd></div><div><dt>Year</dt><dd>2024</dd></div></dl></div></li>...</ul>. Only facts their site states about that job, and photos at least 900 pixels wide.
- ticker: a band of four to eight short words or names running slowly across the page, between two sections. Lively, at home on restaurants, gyms and shops, wrong for law, health and care. <section class="ticker on-accent" data-section="..." data-pattern="ticker"><ul><li>Wood-fired pizza</li><li>Fresh pasta</li>...</ul><ul aria-hidden="true">the same items again</ul></section>. The second list is what makes it run without a gap. No part or wrap, and at most one on a page.
- foot-big: their name set enormous and faint across the very bottom of the footer, as good studios do. <p class="foot-big" style="--letters:7" aria-hidden="true">Cyclone</p> as the last thing inside the footer, after the wrap. Use the short form of the name, one word or two, and set --letters to the number of characters in it, spaces included.
- quote: one real review set large. <figure class="quote" data-stars>the same</figure>. Put it in beside, next to a photo of the work or the people, when there is only one good review.
- contact: a message form next to the address, phone and hours. Only when the brief has a contact section. <div class="wrap contact"><div><h2>...</h2><p>...</p><dl class="details">...</dl></div><form class="form"><label>Name<input name="name" autocomplete="name"></label><label>Email<input type="email" name="email" autocomplete="email"></label><label>Message<textarea name="message" rows="5" required></textarea></label><button class="button" type="submit">Send message</button></form></div>. Exactly these three fields with these names, no action attribute, and nothing else in the form
- details: address, hours, phone. <dl class="details"><div><dt>Address</dt><dd>...</dd></div>...</dl>, usually in beside
- towns: the places they serve. <ul class="towns"><li>Moraga</li>...</ul>. In beside, next to a photo of the place, it is a quiet column list. Directly in the wrap under a heading it becomes a centered row of rounded labels
- faq: three to six real questions. <div class="faq"><details><summary>...</summary><p>...</p></details>...</div>
- close: the last call to act. <section class="part close on-brand" ...><div class="wrap"><p class="big">...</p><div class="actions">...</div></div></section>

THE LOOK OF THE WHOLE PAGE is set by attributes on <body>, which the brief decides. They change every layout at once
- data-header: bar (name left, links right) or center (name in the middle, links in a row below)
- data-top: light, brand or dark, the ground of the header
- data-heads: left, center, or aside, which puts the heading of list, steps, faq, facts, quotes, quote, details, towns and statement sections in a column of its own on the left of large screens
- data-rhythm: airy, even or tight, the space between sections
- data-lines: none, hair (a thin rule between sections on the same ground) or bars (a thick rule above each heading)
- data-photos: plain, matted (a thin white border, like a print) or mono (black and white)
- data-buttons: plain, caps or arrow
- data-motion: none or rise (words drift into place as they come into view)

SMALL PIECES: <em class="hit"> colors one or two words of a headline in the accent color, only on on-brand, on-dark or a photo, where it reads easily. .button, .button.quiet, .link, .lead, .small, .actions, .big`;
