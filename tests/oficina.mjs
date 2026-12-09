// Oficina 2.0 ("Ajustar modelo"): abre pelo menu de Ajustes em qualquer avião, inclusive de fábrica;
// marcadores 3D de cabine/chama/cabide/canhão/roda; nudge com passo; desfazer; e o tiro saindo do ponto editado.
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

// 1) entra pelo menu de Ajustes e abre para um avião DE FÁBRICA
const ab = await p.evaluate(() => { const t = __tomcat;
  const btn = document.getElementById('ofiOpen');
  t.CUST.open('f16');
  const r = t.CUST.recs.f16;
  return { botao: !!btn, ofi: document.getElementById('cust').classList.contains('ofi'),
    aba: !document.getElementById('ofPt').classList.contains('hide'),
    fabrica: !!(r && r.factory), cur: t.CUST.cur,
    semImport: getComputedStyle(document.getElementById('custImp')).display === 'none' }; });
ok.botaoNosAjustes = ab.botao;
ok.abreAvigaoDeFabrica = ab.ofi && ab.fabrica && ab.cur === 'f16';
ok.abreNaAbaPontos = ab.aba;
ok.escondeAImportacao = ab.semImport;

// 2) marcadores: cabine e chama do F-16 aparecem
const mk = await p.evaluate(() => { const m = __tomcat.CUST.marks();
  return { n: m.length, tipos: m.map((x) => x.k), eye: m[0] && m[0].k }; });
ok.marcadores = mk.n >= 2 && mk.eye === 'eye' && mk.tipos.indexOf('fl') >= 0;

// 3) cabide novo: entra na ficha, fica salvo no aparelho e vira marcador
const hp = await p.evaluate(async () => { const t = __tomcat;
  await t.CUST.add('hard', 'aim9', new THREE.Vector3(-3.5, -1.2, 2));
  const A = t.ACFT.f16, saved = JSON.parse(localStorage.getItem('fcs-ofi') || '{}');
  return { pt: A.hard && A.hard.aim9 && A.hard.aim9[0], salvo: !!(saved.f16 && saved.f16.ov && saved.f16.ov.hard),
    marcas: t.CUST.marks().filter((m) => m.k === 'hard').length }; });
ok.cabideNaFicha = !!hp.pt && hp.pt[0] === -3.5 && hp.pt[2] === 2;
ok.cabideSalvoNoAparelho = hp.salvo;
ok.cabideViraMarcador = hp.marcas === 1;

// 4) nudge com passo e desfazer (igual ao Precise Editor do KSP)
const nd = await p.evaluate(async () => { const t = __tomcat;
  const m = t.CUST.marks().find((x) => x.k === 'hard'); t.CUST.sel(m);
  const sel = t.CUST.marks().find((x) => x.k === 'hard');
  t.CUST.ofi.step = .1; await t.CUST.nudge('x', 1); await new Promise((r) => setTimeout(r, 250));
  const depois = t.ACFT.f16.hard.aim9[0][0];
  document.getElementById('ofiUndo').click(); await new Promise((r) => setTimeout(r, 300));
  return { depois, desfeito: t.ACFT.f16.hard.aim9[0][0], tinha: !!sel }; });
ok.nudgeComPasso = Math.abs(nd.depois - (-3.4)) < 1e-6;
ok.desfazerVolta = Math.abs(nd.desfeito - (-3.5)) < 1e-6;

// 5) trem de pouso: cria roda, acerta a altura do solo e dá para tirar
const gr = await p.evaluate(async () => { const t = __tomcat, A = t.ACFT.f16;
  const antes = !!A.pgear; await t.CUST.add('wheel', null, new THREE.Vector3(1.4, -1.0, -1));
  const pg = t.ACFT.f16.pgear; document.getElementById('ofiSit').click(); await new Promise((r) => setTimeout(r, 250));
  const gh = t.ACFT.f16.gearH; document.getElementById('ofiNoGear').click(); await new Promise((r) => setTimeout(r, 250));
  return { antes, rodas: pg && pg.w.length, gh, tirou: !t.ACFT.f16.pgear }; });
ok.criaTrem = !gr.antes && gr.rodas === 1;
ok.assentaNoChao = gr.gh > 0;
ok.tiraTrem = gr.tirou;

// 6) o míssil passa a sair do cabide editado
await start('f16', 'assist');
const fm = await p.evaluate(() => { const t = __tomcat, P = t.P, A = t.ACFT.f16;
  const hard = A.hard && A.hard.aim9 && A.hard.aim9[0]; if (!hard) return { erro: 'sem cabide' };
  P.pos.set(0, 5000, -30000); P.vel.set(0, 0, -260); t.MS.length = 0;
  const b = t.spawnBandit(new THREE.Vector3(0, 5000, -36000), 'fighter', 'mig29', null);
  P.lock = b; P.seek = b; P.wpn = 2; P.state = 'fly'; t.resetStores && t.resetStores();
  const esperado = new THREE.Vector3(hard[0], hard[1], hard[2]).applyQuaternion(P.q).add(P.pos);
  t.fireMissile(); const m = t.MS[t.MS.length - 1]; const d = m ? m.pos.distanceTo(esperado) : 999;
  t.MS.length = 0; return { d, hard }; });
ok.missilSaiDoCabide = fm.d < .35;

// 7) volta tudo ao original
const rs = await p.evaluate(async () => { const t = __tomcat; t.CUST.open('f16');
  document.getElementById('ofiReset').click(); await new Promise((r) => setTimeout(r, 350));
  const saved = JSON.parse(localStorage.getItem('fcs-ofi') || '{}');
  return { hard: !!t.ACFT.f16.hard, pgear: !!t.ACFT.f16.pgear, salvo: !!saved.f16, eye: t.ACFT.f16.eye.slice(0, 2) }; });
ok.voltaAoOriginal = !rs.hard && !rs.pgear && !rs.salvo && Math.abs(rs.eye[0] - 5.95) < .01;

// 8) ficha crua (estilo Overload) e código de compartilhar
const jd = await p.evaluate(async () => { const t = __tomcat; t.CUST.open('f16');
  document.getElementById('ofiJson').value = JSON.stringify({ gLim: 11, ports: [[-1, -0.5, -3]] });
  document.getElementById('ofiJsonGo').click(); await new Promise((r) => setTimeout(r, 350));
  const A = t.ACFT.f16, code = t.CUST.code();
  return { g: A.gLim, porta: A.ports && A.ports[0], code: code.slice(0, 5), temCode: code.length > 20 }; });
ok.fichaCrua = jd.g === 11 && !!jd.porta && jd.porta[2] === -3;
ok.codigoDeCompartilhar = jd.code === 'FCS1:' && jd.temCode;

// 9) ficha de outro jogador: campos estranhos são jogados fora e vira um avião DERIVADO
const mp = await p.evaluate(() => { const t = __tomcat;
  const sujo = { gLim: 12, ports: [[0, 0, -3]], file: 'models/hack.glb', custom: true, qualquer: 1 };
  const limpo = t.CUST.clean(sujo);
  const gBase = t.ACFT.f16.gLim, id = t.CUST.derive('f16', sujo);
  return { chaves: Object.keys(limpo).sort(), id, derivado: id && t.ACFT[id] ? t.ACFT[id].gLim : null,
    arquivoIntacto: id && t.ACFT[id] ? t.ACFT[id].file : null, baseIntacta: t.ACFT.f16.gLim === gBase,
    foraDoHangar: t.playable ? t.playable().indexOf(id) < 0 : true }; });
ok.fichaDeOutroEhFiltrada = mp.chaves.join(',') === 'gLim,ports' ;
ok.aviaoDerivado = mp.derivado === 12 && /models\/f16/.test(mp.arquivoIntacto || '');
ok.naoMexeNoSeuAviao = mp.baseIntacta && mp.foraDoHangar;

// 10) achar a hélice por geometria (modelo exportado como "Object_7" não diz nada pelo nome)
const pr = await p.evaluate(() => { const t = __tomcat;
  const L = [
    { i: 0, n: 'Object_2', t: 669, c: [0, 1.0, 0], s: [9.0, 1.5, 1.3] },      // fuselagem
    { i: 1, n: 'Object_3', t: 11, c: [2.5, 2.2, 0], s: [.05, .5, .6] },        // vidrinho na frente
    { i: 2, n: 'Object_4', t: 269, c: [4.5, 1.2, 0], s: [.25, 3.1, 3.0] },     // HÉLICE
    { i: 3, n: 'Object_5', t: 2678, c: [-.2, .6, 0], s: [2.5, .4, 11] },       // asas
    { i: 4, n: 'Object_9', t: 4951, c: [-4, 1.5, 0], s: [1.5, 1.8, 3] },       // cauda
    { i: 5, n: 'Object_7', t: 3272, c: [1.2, 2.0, 0], s: [1.5, .6, .9] }];     // canopy
  const b2 = t.CUST.findProp(L);
  return { achou: b2 && b2.n.n, antiga: t.CUST.findProp([{ i: 0, n: 'x', t: 3 }]) }; });
ok.achaAHelice = pr.achou === 'Object_4';
ok.fichaAntigaAvisa = pr.antiga === null;
ok.botaoDeAcharHelice = await p.evaluate(() => { __tomcat.CUST.open('f16');
  const b2 = document.querySelector('#ofPec .btn.alt'); return !!b2 && /hélice/i.test(b2.textContent); });

// 11) a hélice gira em TODO avião a hélice (de fábrica ou importado)
const hel = await p.evaluate(async () => { const t = __tomcat, out = {};
  const ids = t.playable().filter((i) => t.ACFT[i].prop);
  for (const id of ids) { t.HG.on = true; t.hgShow(id);
    for (let i = 0; i < 150 && !(t.HG.models[id] && t.HG.cur === t.HG.models[id]); i++) await new Promise((r) => setTimeout(r, 100));
    const h = t.HG.cur && t.HG.cur.userData.hd, pr = h && h.g.userData.prop;
    if (!pr) { out[id] = 'sem hélice marcada'; continue; }
    const a0 = pr.piv.rotation.x; t.propStep(.1); t.propStep(.1);
    out[id] = pr.piv.rotation.x > a0 ? 'gira' : 'parada'; }
  return { ids, out }; });
ok.todoAviaoDeHeliceGira = hel.ids.length > 0 && hel.ids.every((id) => hel.out[id] === 'gira');

// 12) modelo importado com peças sem nome: a hélice é achada e separada sozinha ao carregar
const au = await p.evaluate(() => { const t = __tomcat;
  const sc = new THREE.Group(), mk = (w, h, d, x, y, z, n) => {
    const m = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), new THREE.MeshBasicMaterial()); m.position.set(x, y, z); m.name = n; sc.add(m); return m; };
  mk(9, 1.4, 1.3, 0, 1.5, 0, 'Object_2'); mk(2.5, .3, 11, -.2, 1.2, 0, 'Object_5');
  mk(1.5, 1.8, 3, -4, 2, 0, 'Object_9'); mk(.25, 3.1, 3, 4.5, 1.6, 0, 'Object_4');
  const comHelice = t.custNormalize(sc.clone(), { ax: 'x', nose: 1, prop: true });
  const sc2 = sc.clone(), semHelice = t.custNormalize(sc2, { ax: 'x', nose: 1, prop: false });
  const achou = comHelice.list.find((e) => e.g === 'prop');
  return { achou: achou && achou.n, auto: !!(achou && achou.auto), grupo: comHelice.root.children.some((c) => c.name === 'cx-prop'),
    jato: semHelice.list.every((e) => e.g !== 'prop') }; });
ok.heliceAchadaAoCarregar = au.achou === 'Object_4' && au.auto && au.grupo;
ok.jatoNaoGanhaHelice = au.jato;

// 13) as mensagens da Oficina precisam APARECER (ficavam dentro do bloco de importar, que é escondido)
const ms = await p.evaluate(() => { const t = __tomcat; t.CUST.open('f16');
  const m = document.getElementById('custMsg'), imp = document.getElementById('custImp');
  const vis = getComputedStyle(m).display !== 'none' && !imp.contains(m);
  const b2 = [...document.querySelectorAll('#ofPec button')].find((x) => /hélice/i.test(x.textContent));
  return { vis, temBotao: !!b2, desativado: b2 && b2.disabled, explica: /não teve as peças lidas/i.test(document.getElementById('ofNodes').textContent) }; });
ok.mensagemDaOficinaAparece = ms.vis;
ok.botaoExplicaQuandoNaoDa = ms.temBotao && ms.desativado && ms.explica;

ok.semErros = errs.length === 0;
console.log(JSON.stringify(ok), JSON.stringify({ ab, mk, hp, nd, gr, fm, rs, jd, mp, pr, hel, au, ms }).slice(0, 700), errs.slice(0, 3)); await b.close();
if (Object.values(ok).every(Boolean)) console.log('OK: Oficina 2.0 passou'); else { console.log('FALHOU'); process.exit(1); }
