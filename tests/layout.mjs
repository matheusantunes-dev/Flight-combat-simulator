// Layout limpo da tela inicial: a lista de aviões é uma tira embaixo (fora do cartão), o avião 3D
// aparece em qualquer aba, o cartão não toma a tela toda no celular e os botões de ação continuam funcionando.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const URL0 = (process.env.FCS_URL || 'http://localhost:8080/index.html').split('?')[0];
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const errs = [];
const open = async (w, h, touch) => {
  const ctx = await b.newContext({ viewport: { width: w, height: h }, hasTouch: !!touch, isMobile: !!touch });
  if (process.env.LIBS) {
    const lib = (f) => readFileSync(process.env.LIBS + '/' + f, 'utf8');
    await ctx.route(/three\.min\.js|GLTFLoader\.js|meshopt_decoder\.mjs|fonts\.g|esm\.run/, (r) => {
      const u = r.request().url();
      const f = u.includes('three.min') ? 'three.min.js' : u.includes('GLTFLoader') ? 'GLTFLoader.js' : u.includes('meshopt') ? 'meshopt_decoder.mjs' : null;
      return f ? r.fulfill({ body: lib(f), contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' } }) : r.fulfill({ status: 404, body: '' });
    });
  }
  const p = await ctx.newPage();
  p.on('pageerror', (e) => errs.push(String(e)));
  await p.goto(URL0);
  await p.waitForFunction(() => window.__tomcat && !document.querySelector('#go').disabled, null, { timeout: 120000 });
  await p.waitForTimeout(1200);
  return p;
};
const box = (p, sel) => p.evaluate((s) => { const e = document.querySelector(s); if (!e) return null; const r = e.getBoundingClientRect(); return { x: r.x, y: r.y, w: r.width, h: r.height }; }, sel);

const ok = {};
const p = await open(1280, 720);

// 1) a tira de aviões está fora do cartão, embaixo, e leva os botões de ação junto
const est = await p.evaluate(() => {
  const bar = document.getElementById('acBar'), grid = document.querySelector('[data-k=ac]'), go = document.getElementById('go'), card = document.querySelector('#menu>.card.main');
  return { temBarra: !!bar, gridNaBarra: !!(bar && bar.contains(grid)), gridForaDoCartao: !!(card && !card.contains(grid)),
    goNaBarra: !!(bar && bar.contains(go)), nAvioes: document.querySelectorAll('[data-k=ac] button').length };
});
ok.tiraDeAvioes = est.temBarra && est.gridNaBarra && est.gridForaDoCartao && est.goNaBarra && est.nAvioes > 10;

const bb = await box(p, '#acBar'), cb = await box(p, '#menu>.card.main');
ok.tiraEmbaixo = bb && Math.abs(bb.y + bb.h - 720) < 2 && bb.w > 1200;
ok.cartaoEstreito = cb && cb.w <= 400 && cb.y < 40 && cb.h < 620;
ok.cartaoNaoTampaOAviao = cb && cb.x + cb.w < 640;

// 2) a tira rola na horizontal em vez de empilhar
ok.tiraRola = await p.evaluate(() => { const s = document.querySelector('#acBar .opts.hang');
  return getComputedStyle(s).display === 'flex' && s.scrollWidth > s.clientWidth + 50; });

// 3) o avião 3D continua aparecendo quando você troca de aba (antes o hangar desligava)
await p.click('.tabs button[data-tab=opts]'); await p.waitForTimeout(500);
ok.aviaoEmTodasAsAbas = await p.evaluate(() => __tomcat.HG.on);
ok.comandosNaoSobrepoem = await p.evaluate(() => { const a = document.querySelector('#menu>.card.main').getBoundingClientRect(), k = document.getElementById('keys1').getBoundingClientRect();
  return k.width === 0 || k.x >= a.x + a.width - 2; });

// 4) escolher avião pela tira continua funcionando, e decolar também
await p.click('#fh'); // hangar liberado, para poder escolher qualquer caça
await p.click('.tabs button[data-tab=play]'); await p.waitForTimeout(300);
await p.click('[data-k=ac] button[data-v=f16]'); await p.waitForTimeout(250); // o destaque é imediato, não espera o modelo 3D
const selDbg = await p.evaluate(() => ({ ac: __tomcat.S.ac, cls: document.querySelector('[data-k=ac] button[data-v=f16]').className, fh: !!__tomcat.S.fh }));
ok.escolheNaTira = selDbg.ac === 'f16' && /\bon\b/.test(selDbg.cls);
await p.click('#go'); await p.waitForTimeout(1200);
ok.decolaDaTira = await p.evaluate(() => __tomcat.G.mode === 'play' && document.getElementById('menu').classList.contains('hide'));

// 5) celular: o cartão não toma a tela toda e a tira fica acima dos botões
const m = await open(390, 844, true);
const mc = await box(m, '#menu>.card.main'), mb = await box(m, '#acBar'), ms = await box(m, '#acBar .acStrip');
ok.celularMostraOAviao = mc && mc.h <= 844 * .5;
ok.celularTiraEmbaixo = mb && Math.abs(mb.y + mb.h - 844) < 2 && ms && ms.y < mb.y + mb.h;
ok.celularSemPainelLateral = await m.evaluate(() => getComputedStyle(document.querySelector('.hgpanel')).display === 'none');

ok.semErros = errs.length === 0;
console.log(JSON.stringify(ok), JSON.stringify({ est, bb, cb, mc, mb, selDbg }).slice(0, 400), errs.slice(0, 3));
await b.close();
if (Object.values(ok).every(Boolean)) console.log('OK: layout limpo passou'); else { console.log('FALHOU'); process.exit(1); }
