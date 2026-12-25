import type { Content } from '../content/en';
import { MATRIX } from '../state/optics';
import { STATIONS } from '../state/journey';
import { firstGlass, INDEX } from '../state/layouts';
import { GLIMPSE } from './glimpse';
import { DECADE, MENU_DECADE, scale, sup } from './ring';

export type Page = 'home' | 'document' | 'kit' | 'lost';
/** Where the site is published. */
/** Messengers fetch the picture of a link from outside, so its address has to be whole. */
const HOST = 'https://samandarmansurkhodjaev2713.github.io';
const SITE = '/reticle/';
const FILES: Record<Page, string> = {
  home: './',
  document: 'document.html',
  kit: 'kit.html',
  lost: '404.html',
};

interface Context {
  readonly t: Content;
  readonly page: Page;
  /** From this file to the site root: './' or '../'. */
  readonly root: string;
}

const number = (t: Content, v: number): string => {
  const s = `${v < -0.004 ? '−' : ''}${Math.abs(v).toFixed(2)}`;
  return t.lang === 'ru' ? s.replace('.', ',') : s;
};
const corners = '<i></i><i></i><i></i><i></i>';
/** The same place before a request and after it. */
const either = (fresh: string, filed: string): string =>
  `<span class="fresh">${fresh}</span><span class="filed">${filed}</span>`;
/** What is said while the picture can be turned and lit, and what is said under a photograph. */
const moving = (live: string, flat = ''): string =>
  `<span class="moving">${live}</span>${flat ? `<span class="flat">${flat}</span>` : ''}`;
const mark = (href: string, text: string, short = ''): string =>
  `<a class="mark" href="${href}">${corners}<span>${text}</span>${short ? `<span class="short" aria-hidden="true">${short}</span>` : ''}</a>`;
const still = ({ root }: Context, name: string, alt: string, eager = false): string =>
  `<figure class="still" role="img" aria-label="${alt}"><img src="${root}stills/${name}.webp" alt="" width="900" height="900"${eager ? '' : ' loading="lazy"'} decoding="async"></figure>`;

const kitLink = (c: Context): string => (c.page === 'home' ? '#request' : FILES.kit);

function header(c: Context): string {
  const { t, page, root } = c;
  const ru = t.lang === 'ru';
  const other = `${ru ? '../' : 'ru/'}${page === 'home' ? '' : FILES[page]}`;
  const swap = `<a class="lang" data-lang href="${other || './'}${ru ? '?lang=en' : '?lang=ru'}" lang="${t.other.lang}" hreflang="${t.other.lang}" aria-label="${t.other.label}: ${t.other.name}">${t.other.label}</a>`;
  const home = page === 'home' ? '#wafer' : FILES.home;
  const link = (i: number): string =>
    `${page === 'home' ? '' : FILES.home}#${STATIONS[i]?.id ?? ''}`;
  return `<header class="top">
<a class="skip" href="${kitLink(c)}">${t.skip}</a>
<a class="word" href="${home}" aria-label="${t.nav.home}">Reticle</a>
<nav class="pages" aria-label="${t.nav.pages}">${page === 'document' ? `<b aria-current="page">${t.nav.document}</b>` : `<a href="${FILES.document}">${t.nav.document}</a>`}${swap}</nav>
<button type="button" class="hear" data-sound aria-pressed="false"><span class="meter" aria-hidden="true"><i></i><i></i><i></i><i></i></span><span class="name">${t.nav.sound}</span></button>
<button type="button" class="dial" aria-haspopup="dialog" aria-expanded="false" data-menu><svg viewBox="-12 -12 24 24" aria-hidden="true"><circle r="9"/><path d="M0 -12V-6"/></svg><b data-power>${sup(page === 'home' ? -1 : 0)}</b><span>${t.nav.scales}</span></button>
${mark(kitLink(c), either(t.nav.request, t.nav.requested), either(t.nav.requestShort, t.nav.requestedShort))}
</header>
<dialog class="menu" aria-label="${t.nav.scales}">
<div class="sheet"></div>
<div class="wheel" aria-hidden="true"><div class="glass">${STATIONS.map((s) => `<img alt="" data-src="${root}stills/${s.id}.webp">`).join('')}</div>${scale(MENU_DECADE)}</div>
<ol class="stops">${t.stations.map((s, i) => `<li><a href="${link(i)}" data-stop="${i}"><b>${sup(STATIONS[i]?.power ?? 0)}</b> <span>${s}</span></a></li>`).join('')}<li class="aside"><a href="${FILES.document}">${t.nav.document}</a></li><li class="aside">${swap}</li></ol>
<p class="hint">${t.nav.menuHint}</p>
<button type="button" class="link sound" data-sound aria-pressed="false" data-on="${t.nav.soundOn}" data-off="${t.nav.soundOff}">${t.nav.soundOff}</button>
<button type="button" class="mark shut" data-close>${corners}<span>${t.nav.close}</span></button>
</dialog>
<p class="say" role="status" data-say="${t.nav.changed}"></p>`;
}

const footer = ({ t }: Context): string =>
  `<footer class="foot"><p><a href="mailto:${t.footer.mail}">${t.footer.mail}</a></p><p>${t.footer.demo}</p></footer>`;

/** Each output with its row of the table. Inputs three and four are dark, so two terms are the whole sum. */
const outputs = (t: Content): string =>
  `<div class="outs"><p class="heads" aria-hidden="true"><b></b><span>× a</span><span>× b</span><span>${t.mesh.light}</span><span class="long">${t.mesh.sum}</span><span class="brief">${t.mesh.sumShort}</span></p><ol aria-label="${t.mesh.out}">${MATRIX.map(
    ([a = 0, b = 0], i) =>
      `<li><b>y<sub>${i + 1}</sub></b><span class="eq"><span>${number(t, a)}<i>a</i></span><span><i>${b < -0.004 ? ' − ' : ' + '}</i>${number(t, Math.abs(b))}<i>b</i></span></span><span><small>${t.mesh.light}</small> <output data-light>0</output></span><span><small>${t.mesh.sum}</small> <output data-sum>0</output></span></li>`,
  ).join('')}</ol></div>`;
const input = (t: Content, key: 'a' | 'b', value: number): string =>
  `<label class="in in-${key}"><span class="name"><span class="what">${t.mesh[key].slice(0, -1)}</span>${key} <b data-value="${key}">${number(t, value)}</b></span><input type="range" min="-1" max="1" step="0.05" value="${value}" data-input="${key}"></label>`;
const controls = (t: Content): string => input(t, 'a', 0.8) + input(t, 'b', 0.35);

function form({ t }: Context, level: 1 | 2): string {
  const f = t.form;
  const field = (id: string, label: string, control: string): string =>
    `<div class="field"><label for="${id}">${label}</label>${control}<p class="error" id="${id}-error" role="alert"></p></div>`;
  const box = (id: string, rest: string): string =>
    `<input id="${id}" name="${id}" aria-describedby="${id}-error" required ${rest}>`;
  return `<div class="request">
<div class="ask"><h${level}>${f.title}</h${level}><p class="lead">${f.lead}</p>
<form novalidate data-errors="${JSON.stringify(f.errors).replaceAll('"', '&quot;')}" data-done="${f.doneFor}">
${field('name', f.name, box('name', 'autocomplete="name"'))}
${field('email', f.email, box('email', 'type="email" autocomplete="email" inputmode="email"'))}
${field('lab', f.lab, box('lab', 'autocomplete="organization"'))}
${field('use', f.use, '<textarea id="use" name="use" rows="3" aria-describedby="use-error" required></textarea>')}
<div class="send"><button type="submit" class="mark" data-busy="${f.sending}">${corners}<span>${f.send}</span></button><p><b>${f.demo}</b> ${f.demoText}</p></div>
<p class="error failed" role="alert" tabindex="-1"></p>
<details><summary>${f.controls}</summary><label class="check"><input type="checkbox" name="fail"> ${f.fail}</label></details>
<noscript><p>${f.noscript}</p></noscript></form></div>
<div class="done" tabindex="-1" hidden><h2>${f.done}</h2><p class="lead">${f.doneLead}</p><p data-for></p><p class="row"><button type="button" class="link" data-change>${f.change}</button><button type="button" class="link" data-again>${f.again}</button></p></div>
</div>`;
}

/** Puts the glass and the words beside it in their places while the page is still being read. */
const early = (): string =>
  `<script>(function(){var e=document.documentElement;if(!e.classList.contains('live')||location.hash||(history.state&&history.state.spot))return;var g=(${firstGlass.toString()})(e.clientWidth,innerHeight),p=document.querySelector('.poster');p.style.transform='translate('+g[0]+'px,'+g[1]+'px) scale('+g[2]/100+')';p.firstChild.style.transform='translate(0px,'+(g[3]-g[1])/g[2]*100+'px) scale('+g[4]/g[2]+')';var w=e.clientWidth,r=document.querySelector('.eye .ring'),a=w<760||(w<=1000&&innerHeight>=w)?${INDEX.phone[0]}:${INDEX.desk[0]},s=g[2]*2.27+'px';r.style.cssText='width:'+s+';height:'+s+';transform:translate('+g[0]+'px,'+g[1]+'px) translate(-50%,-50%)';r.firstChild.style.transform='rotate('+(a+${DECADE})+'deg)';r.lastChild.style.transform='rotate('+a+'deg)';e.style.setProperty('--col-1',g[0]-g[2]*1.135-26+'px');e.style.setProperty('--under',g[1]+g[2]*1.135+(e.clientWidth<600?6:18)+'px');e.classList.add('early')})()</script>`;

function home(c: Context): string {
  const { t } = c;
  const pass = (text: string, side = ''): string => `<p class="pass${side}">${text}</p>`;
  const station = (i: number, body: string, picture: string): string =>
    `<section class="station" id="${STATIONS[i]?.id ?? ''}" data-station="${i}">${picture}<div class="words">${body}</div></section>`;
  return `<div class="eye" aria-hidden="true"><canvas></canvas><div class="poster"><img src="${c.root}stills/wafer.webp" alt="" width="200" height="200" decoding="async" style="background:url(${GLIMPSE}) 0 0/100% 100%"></div>${scale()}<div class="cross"></div><div class="bar"><i></i><span></span></div></div>${early()}
<div class="hand" aria-hidden="true"></div>
<div class="tags" aria-hidden="true">${t.chip.tags.map((s) => `<span>${s}</span>`).join('')}</div>
<div class="dims" aria-hidden="true"><svg><path/></svg><span>${t.waveguide.wide}</span><span>${t.waveguide.high}</span></div>
<div class="reach" aria-hidden="true"><span>${t.kit.inFrame}</span> <b></b></div>
<main id="main">
${station(0, `<h1>${t.wafer.title}</h1><p class="lead">${t.wafer.lead} ${moving(t.wafer.leadTurn, t.wafer.leadScroll)}</p><p class="small lamp moving"><span class="mouse">${t.wafer.lamp}</span><span class="touch">${t.wafer.lampTouch}</span></p><p class="small filed" data-mine="${t.wafer.mine}"></p><button type="button" class="link tilt" data-tilt hidden>${t.wafer.tilt}</button>`, still(c, 'wafer', t.wafer.alt, true))}
${station(1, `<h2>${t.chip.title}</h2><p class="lead">${t.chip.lead}</p><p class="row"><button type="button" class="mark" data-beam>${corners}<span>${t.chip.beam}</span></button></p><p class="small reply">${moving(t.chip.reply, t.chip.crossing)}</p>`, pass(t.chip.pass) + pass(either(t.chip.take, t.chip.takeMine), ' across') + still(c, 'chip', t.chip.alt))}
${station(2, `<div class="head"><h2>${t.mesh.title}</h2><p class="lead"><span class="long">${t.mesh.lead}</span><span class="brief">${t.mesh.leadShort}<span class="rule">${t.mesh.leadRule}</span></span></p></div>${controls(t)}${outputs(t)}<div class="play"><button type="button" class="mark" data-cancel>${corners}<span>${t.mesh.cancel}</span></button><button type="button" class="mark" data-ones>${corners}<span>${t.mesh.ones}</span></button><button type="button" class="link" data-sound aria-pressed="false">${t.mesh.listen}</button></div><p class="small note"><span class="long">${t.mesh.note}</span><span class="brief">${t.mesh.noteShort}</span></p><svg class="leads" aria-hidden="true"><path/></svg>`, pass(t.mesh.pass) + still(c, 'mesh', t.mesh.alt))}
${station(3, `<h2>${t.waveguide.title}</h2><p class="lead">${t.waveguide.lead}</p><p class="small note" id="note-1" tabindex="-1"><sup>1</sup> <span class="long">${t.waveguide.note}</span><span class="brief">${t.waveguide.noteShort}</span></p><p class="huge">${t.waveguide.number}<span>${t.waveguide.unit}<a href="#note-1" aria-label="${t.waveguide.noteLabel}">1</a></span></p><p class="per">${t.waveguide.per}</p><p class="small rival">${t.waveguide.rival}</p>`, pass(t.waveguide.pass) + still(c, 'waveguide', t.waveguide.alt))}
${station(4, `<h2>${t.crystal.title}</h2><p class="lead">${t.crystal.lead}</p><p class="small note">${t.crystal.note}</p>`, pass(t.crystal.pass) + still(c, 'crystal', t.crystal.alt))}
${station(5, `<h2>${t.kit.title}</h2><p class="lead">${t.kit.lead} ${moving(t.kit.leadTurn)}</p><p class="row">${mark('#request', either(t.nav.request, t.nav.requested))}<a class="link" href="${FILES.document}">${t.kit.method}</a></p>`, pass(t.kit.pass) + still(c, 'kit', t.kit.alt))}
<div class="turntable" role="slider" tabindex="0" aria-label="${t.kit.turn}" aria-valuemin="-180" aria-valuemax="180" aria-valuenow="0" hidden></div>
<section class="last" id="request">${form(c, 2)}</section>
</main>${footer(c)}`;
}

function article(c: Context): string {
  const { t } = c;
  const d = t.document;
  const list = (items: readonly string[]): string =>
    `<ul class="list">${items.map((s) => `<li>${s}</li>`).join('')}</ul>`;
  return `<main id="main" class="paper"><h1>${d.title}</h1>
<section><h2>${d.real[0] ?? ''}</h2><p class="lead">${d.real[1] ?? ''}</p></section>
<section><h2>${d.parts}</h2><table class="facts"><tbody>${d.table.map((r) => `<tr><th scope="row">${r[0] ?? ''}</th><td>${r[1] ?? ''}</td></tr>`).join('')}</tbody></table><p>${d.reticle}</p></section>
<section id="calc"><h2>${d.how}</h2><p>${d.howText}</p>
<table class="matrix"><caption>${d.matrix}</caption><tbody>${MATRIX.map((r) => `<tr>${r.map((v) => `<td>${number(t, v)}</td>`).join('')}</tr>`).join('')}</tbody></table>
<div class="bench">${controls(t)}${outputs(t)}</div><p>${d.check}</p></section>
<section><h2>${d.energy}</h2><p>${d.energyText}</p><p>${d.rival} <a href="https://arxiv.org/abs/1704.04760">${d.source}</a></p><p class="small">${d.energyNote}</p></section>
<section><h2>${d.drawn}</h2>${list(d.drawnList)}</section>
<section><h2>${d.kit}</h2>${list(d.kitList)}<p class="row">${mark(FILES.kit, either(t.nav.request, t.nav.requested))}</p></section>
</main>${footer(c)}`;
}

const lost = ({ t }: Context): string =>
  `<main id="main" class="lost"><h1>${t.lost.title}</h1><label class="focus"><span>${t.lost.focus}</span><input type="range" min="0" max="100" value="12" data-focus></label><p class="lead">${t.lost.lead}</p><p>${mark(FILES.home, t.lost.back)}</p></main>`;

const body = (c: Context): string => {
  switch (c.page) {
    case 'home':
      return home(c);
    case 'document':
      return article(c);
    case 'kit':
      return `<main id="main" class="paper order">${form(c, 1)}${still(c, 'kit', c.t.kit.alt, true)}</main>${footer(c)}`;
    case 'lost':
      return lost(c);
  }
};

/**
 * Runs before paint. A first visit with a Russian browser goes to /ru/, but a link always wins:
 * ?lang= is an explicit choice, and moving inside the site never redirects.
 */
const boot = (c: Context): string => {
  const { t, page } = c;
  const steer =
    t.lang === 'en'
      ? `var q=new URLSearchParams(location.search).get('lang'),s=null;try{if(q)localStorage.setItem('reticle-lang',q);s=localStorage.getItem('reticle-lang')}catch(e){}
if(!q&&!location.hash&&document.referrer.indexOf(location.origin)!==0&&(s==='ru'||(!s&&/^ru/i.test(navigator.language))))location.replace('ru/${page === 'home' ? '' : FILES[page]}');`
      : `try{localStorage.setItem('reticle-lang','ru')}catch(e){}`;
  // One 404 file answers for every address, however deep, so its links hang on a fixed base. It is written
  // for the published site; anywhere else the script puts it right before the first link is read.
  const base =
    page === 'lost'
      ? `var b=document.querySelector('base'),p=location.pathname,own=/404(\\.html)?$/.test(p),at=p.indexOf('${SITE}')===0?'${SITE}':'/';if(own&&at==='/')b.href=p.replace(/[^/]*$/,'');else b.href=at+'${t.lang === 'ru' ? 'ru/' : ''}';${t.lang === 'en' ? `if(!own&&p.indexOf(at+'ru/')===0)location.replace(at+'ru/404.html');` : ''}`
      : '';
  const live =
    page === 'home'
      ? `if('WebGL2RenderingContext' in window)document.documentElement.classList.add('live');`
      : '';
  const fixed = page === 'lost' ? `<base href="${SITE}${t.lang === 'ru' ? 'ru/' : ''}">` : '';
  const mine = `try{if(localStorage.getItem('reticle-request'))document.documentElement.classList.add('asked')}catch(e){}`;
  return `${fixed}<script>document.documentElement.classList.add('js');${mine}${base}${page === 'lost' ? '' : steer}${live}</script>`;
};

const ICON =
  "data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' viewBox='0 0 32 32'%3E%3Cpath fill='%23ffd400' d='M0 0h32v32H0z'/%3E%3Ccircle cx='16' cy='16' r='10.5' fill='%230b0b0c'/%3E%3Cpath d='M16 1v9M16 22v9M1 16h9M22 16h9' stroke='%230b0b0c' stroke-width='2.4'/%3E%3Ccircle cx='16' cy='16' r='2.2' fill='%23ff4b1f'/%3E%3C/svg%3E";

export function render(html: string, t: Content, page: Page): string {
  const root = t.lang === 'ru' ? '../' : './';
  const c: Context = { t, page, root };
  const file = page === 'home' ? '' : FILES[page];
  const head = `<meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">
${boot(c)}
<title>${t.titles[page]}</title><meta name="description" content="${t.description}"><meta name="theme-color" content="#ffd400">
<meta property="og:title" content="${t.titles[page]}"><meta property="og:description" content="${t.description}"><meta property="og:type" content="website">
<meta property="og:site_name" content="Reticle"><meta property="og:locale" content="${t.lang === 'ru' ? 'ru_RU' : 'en_US'}"><meta property="og:url" content="${HOST}${SITE}${t.lang === 'ru' ? 'ru/' : ''}${page === 'lost' ? '' : file}">
<meta property="og:image" content="${HOST}${SITE}cover-${t.lang}.jpg"><meta property="og:image:type" content="image/jpeg"><meta property="og:image:width" content="1200"><meta property="og:image:height" content="630"><meta property="og:image:alt" content="${t.wafer.alt}">
<meta name="twitter:card" content="summary_large_image">
<link rel="icon" href="${ICON}">
<link vite-ignore rel="alternate" hreflang="en" href="${t.lang === 'ru' ? '../' : './'}${file}"><link vite-ignore rel="alternate" hreflang="ru" href="${t.lang === 'ru' ? './' : 'ru/'}${file}">
<link rel="preload" href="${root}fonts/${t.lang === 'ru' ? 'dela-c' : 'mona'}.woff2" as="font" type="font/woff2" crossorigin>
${
  page === 'home'
    ? `<link rel="expect" href="#wafer" blocking="render">
<link rel="preload" href="${root}stills/wafer.webp" as="image" type="image/webp" fetchpriority="high">
`
    : ''
}<link rel="stylesheet" href="${root}src/styles/main.css">
<script type="module" src="${root}src/main.ts"></script>`;
  return html
    .replace('<html>', `<html lang="${t.lang}" data-page="${page}">`)
    .replace('<!--head-->', head)
    .replace('<!--body-->', header(c) + body(c));
}
