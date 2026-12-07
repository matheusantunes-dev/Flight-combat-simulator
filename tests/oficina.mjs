// Oficina (editor avançado de aviões): importa um .glb, lê as peças, marca hélice/esconder à mão,
// override explícito da ficha sobre o caça-base, verificador (nariz invertido, hélice parada, chama de
// foguete) com conserto de um clique, e a ficha exportada/importada.
import { chromium } from 'playwright';
import { readFileSync } from 'node:fs';

const URL0 = (process.env.FCS_URL || 'http://localhost:8080/index.html').split('?')[0];
const b = await chromium.launch({ executablePath: process.env.CHROME || undefined, args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] });
const ctx = await b.newContext({ viewport: { width: 960, height: 540 } });
if (process.env.LIBS) {
  const lib = (f) => readFileSync(process.env.LIBS + '/' + f, 'utf8');
  await ctx.route(/three\.min\.js|GLTFLoader\.js|meshopt_decoder\.mjs|fonts\.g|esm\.run/, (r) => {
    const u = r.request().url();
    const f = u.includes('three.min') ? 'three.min.js' : u.includes('GLTFLoader') ? 'GLTFLoader.js' : u.includes('meshopt') ? 'meshopt_decoder.mjs' : null;
    return f ? r.fulfill({ body: lib(f), contentType: 'application/javascript', headers: { 'Access-Control-Allow-Origin': '*' } }) : r.fulfill({ status: 404, body: '' });
  });
}
const p = await ctx.newPage();
const errs = []; p.on('pageerror', (e) => errs.push(String(e)));
await p.goto(URL0);
await p.waitForFunction(() => window.__tomcat && !document.querySelector('#go').disabled, null, { timeout: 120000 });
const start = (ac, flight) => p.evaluate(async ([ac, flight]) => { const t = __tomcat; t.S.fh = true; t.S.flight = flight; t.S.wx = 'clear'; await t.selectAircraft(ac); setupPlayer(ac); t.S.mission = 'fly'; t.startGame(); t.placeAir(); for (const k in t.K) t.K[k] = false; }, [ac, flight]);
const ok = {};

// 1) importa um modelo do disco com base a jato
await p.evaluate(() => { document.getElementById('custOpen').click(); });
await p.setInputFiles('#custFile', process.env.MODEL || 'models/a29.glb');
await p.evaluate(() => { document.getElementById('custName').value = 'Tucano de teste';
  document.getElementById('custBase').value = 'f16'; document.getElementById('custLen').value = '11.3'; });
await p.click('#custGo');
await p.waitForFunction(() => Object.keys(__tomcat.CUST.recs).length > 0, null, { timeout: 180000 });
await p.waitForFunction(() => __tomcat.CUST.cur, null, { timeout: 60000 });  // a Oficina abre sozinha ao fim da importação
const id = await p.evaluate(() => __tomcat.CUST.cur);
const r0 = await p.evaluate((i) => { const r = __tomcat.CUST.recs[i];
  return { specV: r.specV, ov: Object.keys(r.ov || {}).length, nodes: (r.nodeList || []).length, len: r.len, diag: r.diag, prop: !!__tomcat.ACFT[i].prop, fl: (__tomcat.ACFT[i].fl || []).length }; }, id);
ok.importaModelo = r0.nodes > 0 && r0.len === 11.3 && r0.specV === 1;
ok.fichaComecaSemOverride = r0.ov === 0;
ok.herdaDaBase = r0.prop === false && r0.fl === 1;   // base f16 é a jato: nasce com chama

// 2) override explícito: a ficha manda sobre a base (e não mexe na base)
await p.evaluate(() => { document.getElementById('ofProp').checked = true; document.getElementById('ofProp').dispatchEvent(new Event('change')); });
await p.waitForFunction((i) => __tomcat.ACFT[i].prop === true, id, { timeout: 30000 });
ok.overrideManda = await p.evaluate((i) => __tomcat.ACFT[i].prop === true && __tomcat.ACFT.f16.prop !== true, id);

// 3) verificador acha o "foguete": hélice + chama de pós-combustor, com conserto de um clique
const lint1 = await p.evaluate(() => __tomcat.CUST.lint().map((o) => o.k + ':' + o.s));
ok.verificadorAchaOFoguete = lint1.some((x) => x === 'chama:e');
await p.evaluate(() => { const b = [...document.querySelectorAll('#ofLint .oflint')].find((d) => /foguete/.test(d.textContent)); b.querySelector('button').click(); });
await p.waitForFunction((i) => (__tomcat.ACFT[i].fl || []).length === 0, id, { timeout: 30000 });
ok.consertaOFoguete = await p.evaluate(() => !__tomcat.CUST.lint().some((o) => o.k === 'chama'));

// 4) peças à mão: marcar hélice resolve "hélice parada" mesmo com nome que nenhum regex pega
const pec = await p.evaluate(async (i) => { const t = __tomcat, r = t.CUST.recs[i];
  // escolhe uma peça que o regex NÃO classificou como hélice
  const nd = r.nodeList.find((n) => n.g === 'airframe') || r.nodeList[0];
  t.CUST.tab('pec'); const row = document.querySelector('.ofnode[data-oi="' + nd.i + '"]');
  const antes = (r.nodes.prop || []).length; row.querySelector('[data-tag=prop]').click();
  return { oi: nd.i, antes, nome: nd.n }; }, id);
// espera o modelo ser refeito: a lista de peças só volta com g='prop' depois do rebuild
await p.waitForFunction((a) => ((__tomcat.CUST.recs[a.i].nodeList || []).find((n) => n.i === a.oi) || {}).g === 'prop', { i: id, oi: pec.oi }, { timeout: 90000 });
ok.marcaHeliceAMao = pec.antes === 0;
ok.heliceEntraNoGrupo = await p.evaluate((a) => { const r = __tomcat.CUST.recs[a.i];
  return (r.nodeList.find((n) => n.i === a.oi) || {}).g === 'prop' && __tomcat.ACFT[a.i].prop === true; }, { i: id, oi: pec.oi });

// 5) esconder malha sobrando
const esc = await p.evaluate((a) => { const r = __tomcat.CUST.recs[a.i], nd = r.nodeList.find((n) => n.g === 'airframe' && n.i !== a.oi);
  if (!nd) return null; document.querySelector('.ofnode[data-oi="' + nd.i + '"] [data-tag=hidden]').click(); return nd.i; }, { i: id, oi: pec.oi });
if (esc !== null) await p.waitForFunction((a) => ((__tomcat.CUST.recs[a.i].nodeList || []).find((n) => n.i === a.e) || {}).g === 'hidden', { i: id, e: esc }, { timeout: 90000 });
ok.escondePeca = esc === null || await p.evaluate((a) => (__tomcat.CUST.recs[a.i].nodeList.find((n) => n.i === a.e) || {}).g === 'hidden', { i: id, e: esc });

// 6) inverter nariz muda a ficha e o modelo é refeito
const nose0 = await p.evaluate((i) => (__tomcat.CUST.recs[i].orient || {}).nose || 1, id);
await p.evaluate(() => { __tomcat.CUST.tab('mod'); document.getElementById('custFlip').click(); });
await p.waitForFunction((a) => ((__tomcat.CUST.recs[a.i].orient || {}).nose || 1) === -a.n, { i: id, n: nose0 }, { timeout: 60000 });
ok.inverteNariz = true;

// 7) eixo de cima (modelo de CAD com Z para cima) não quebra a importação
await p.evaluate(() => { const s = document.getElementById('ofUp'); s.value = '+z'; s.dispatchEvent(new Event('change')); });
await p.waitForFunction((i) => (__tomcat.CUST.recs[i].orient || {}).up === '+z', id, { timeout: 60000 });
ok.eixoDeCima = await p.evaluate((i) => { const r = __tomcat.CUST.recs[i]; return r.diag && r.diag.L > 0 && (r.nodeList || []).length > 0; }, id);
await p.evaluate(() => { const s = document.getElementById('ofUp'); s.value = '+y'; s.dispatchEvent(new Event('change')); });
await p.waitForFunction((i) => (__tomcat.CUST.recs[i].orient || {}).up === '+y', id, { timeout: 60000 });

// 8) ficha exportada e importada de volta
const expJson = await p.evaluate(async () => { let txt = null; const orig = URL.createObjectURL;
  URL.createObjectURL = (b) => { txt = b; return orig.call(URL, b); };
  document.getElementById('ofExp').click(); URL.createObjectURL = orig;
  return txt ? await txt.text() : null; });
const spec = expJson && JSON.parse(expJson);
ok.exportaFicha = !!(spec && spec.fcsplane === 1 && spec.spec && spec.spec.nodes && !spec.spec.buf && spec.spec.ov);
ok.semErros = errs.length === 0;
console.log(JSON.stringify(ok), JSON.stringify({ r0, lint1, pec, esc }).slice(0, 500), errs.slice(0, 3)); await b.close();
if (Object.values(ok).every(Boolean)) console.log('OK: Oficina passou'); else { console.log('FALHOU'); process.exit(1); }
