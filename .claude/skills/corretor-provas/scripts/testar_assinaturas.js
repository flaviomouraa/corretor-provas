#!/usr/bin/env node
/*
 * Testa o plano grátis/Pro, a assinatura pela Kiwify e a administração, com o Supabase simulado
 * e o receptor de avisos da Kiwify de verdade (supabase/functions/kiwify/index.ts).
 *
 *   python3 tools/build_pwa.py
 *   node .claude/skills/corretor-provas/scripts/testar_assinaturas.js [raiz-do-projeto]
 */
const http = require("http");
const fs = require("fs");
const path = require("path");
const { chromium } = require("playwright");
const { criarMock, ouvir } = require("./mock_supabase");

const ROOT = path.resolve(process.argv[2] || path.join(__dirname, "../../../.."));
const DOCS = path.join(ROOT, "docs");
const M = criarMock(ROOT);
M.todosPro = false; // regras da 1.6: Pro só com assinatura, cortesia ou administrador
const DIA = 86400000;

function staticServer(dir) {
  const types = { ".html": "text/html", ".js": "text/javascript", ".webmanifest": "application/manifest+json", ".png": "image/png", ".css": "text/css" };
  return http.createServer((req, res) => {
    const u = decodeURIComponent(req.url.split("?")[0]), f = path.join(dir, u.endsWith("/") ? u + "index.html" : u);
    if (!f.startsWith(dir) || !fs.existsSync(f)) { res.writeHead(404); return res.end(); }
    res.writeHead(200, { "content-type": types[path.extname(f)] || "application/octet-stream" }); fs.createReadStream(f).pipe(res);
  });
}
const listen = (srv) => new Promise((r) => srv.listen(0, "127.0.0.1", () => r(srv.address().port)));
const failures = [];
const check = (ok, msg) => { console.log(`${ok ? "OK  " : "FALHOU"}  ${msg}`); if (!ok) failures.push(msg); };

/* aviso da Kiwify, no formato usado por ela (campos com nomes alternativos também são aceitos) */
function aviso(tipo, { email, pedido, sub, statusSub, ate, produto = "prod-corretor", plano = "Mensal", freq = "monthly", orderStatus = "paid" }) {
  return { webhook_event_type: tipo, order_id: pedido, order_ref: pedido && "REF" + pedido.slice(-4), order_status: orderStatus,
    Product: { product_id: produto, product_name: "Corretor de Provas Pro" },
    Customer: { email, full_name: "Professora Compradora", CPF: "12345678900", mobile: "+5581999999999" },
    Subscription: sub ? { id: sub, status: statusSub || "active", plan: { name: plano, frequency: freq }, customer_access: ate ? { access_until: ate } : undefined } : undefined,
    subscription_id: sub };
}
async function enviarAviso(corpo, token = M.kiwifyEnv.KIWIFY_TOKEN) {
  const r = await fetch(`${M.base}/functions/v1/kiwify?token=${encodeURIComponent(token)}`, { method: "POST", headers: { "content-type": "application/json" }, body: JSON.stringify(corpo) });
  return { status: r.status, body: await r.json().catch(() => null) };
}

(async () => {
  await ouvir(M);
  const site = `http://127.0.0.1:${await listen(staticServer(DOCS))}/`;
  const browser = await chromium.launch();
  const errs = [];
  async function device(name) {
    const ctx = await browser.newContext({ viewport: { width: 400, height: 860 } });
    const p = await ctx.newPage();
    p.on("pageerror", (e) => errs.push(`${name}: ${e.message}`));
    await p.goto(site);
    await p.evaluate((u) => { SUPA.url = u; SUPA.key = "chave-publica-teste"; renderLock(); }, M.base);
    return { ctx, p };
  }
  async function criarConta(p, nome, user, pw) {
    await p.click("#m-new"); await p.fill("#nw-name", nome); await p.fill("#nw-user", user); await p.fill("#nw-pw", pw); await p.fill("#nw-pw2", pw);
    await p.check("#nw-aceite"); await p.click("#new-f button[type=submit]");
    await p.waitForSelector("#rc-ok", { timeout: 30000 }); await p.check("#rc-ok"); await p.click("#rc-done");
    await p.waitForSelector("#bv-ex"); await p.click("#bv-ex"); await p.waitForSelector("#view h1");
  }
  const syncNowP = (p) => p.evaluate(async () => { await syncNow(); });
  const estado = (p) => p.evaluate(() => ({ pro: ehPro(), on: sync.on, gratis: !!sync.gratis, who: document.querySelector("#who").textContent, n: S.data.results.length }));
  const modalAberto = async (p, texto) => { const t = await p.evaluate(() => !document.querySelector("#modal").hidden && document.querySelector("#modal").innerText); await p.evaluate(() => closeModal()); return !!t && t.includes(texto); };

  // ---- 0. antes de rodar o SQL da 1.6, nada muda ----
  M.semPlanos = true;
  const Z = await device("antes-do-sql");
  await criarConta(Z.p, "Zé", "ze.antigo", "senha-ze-123");
  let z = await estado(Z.p);
  check(z.on && z.pro && M.tables.cofres.length === 1, "sem o SQL novo no servidor, o app continua como antes (tudo liberado e sincronizando)");
  M.semPlanos = false;

  // ---- 1. conta nova = plano grátis ----
  const P = await device("prof");
  await criarConta(P.p, "Bia Souza", "bia.souza", "senha-bia-123");
  let e = await estado(P.p);
  check(!e.pro && e.gratis && !e.on && /Grátis/.test(e.who), "conta nova começa no plano grátis (cabeçalho mostra “Grátis”, sem sincronizar)");
  check(M.tables.cofres.length === 1, "no plano grátis os dados não vão para o servidor");
  check(M.tables.recuperacao.length >= 1, "mesmo no grátis, a chave de recuperação fica cadastrada no servidor");

  // ---- 2. limites do grátis ----
  await P.p.evaluate(async () => { S.data.gabaritos.unshift(stamp({ id: "gb1", code: 300, name: "Minha prova", nQ: 10, nAlt: 4, points: 10, key: Array(10).fill(0), created: Date.now() })); await persist(); go("gabaritos"); });
  await P.p.click("#new-gab");
  check(await modalAberto(P.p, "1 gabarito por vez"), "grátis: segundo gabarito pede o plano Pro (exemplos não contam)");
  // 1.7.1: gabarito de até 10 questões e Resultados só com Resumo e Alunos
  await P.p.evaluate(() => { S.edit = { id: null, name: "Grande", subject: "", nQ: 10, nAlt: 5, points: 10, layout: "colunas", key: Array(10).fill(0) }; render(); });
  check(await P.p.evaluate(() => +document.querySelector("#ed-nq").max === 10), "grátis: o cadastro aceita no máximo 10 questões");
  await P.p.fill("#ed-nq", "20"); await P.p.dispatchEvent("#ed-nq", "change"); await P.p.waitForTimeout(150);
  check(await modalAberto(P.p, "até 10 questões"), "grátis: pedir mais de 10 questões abre o plano Pro");
  check(await P.p.evaluate(() => S.edit.nQ === 10), "grátis: o gabarito fica com 10 questões");
  await P.p.evaluate(async () => { S.edit = null; S.data.gabaritos.push(stamp({ id: "gb20", code: 301, name: "Antiga do Pro", nQ: 20, nAlt: 5, points: 10, key: Array(20).fill(1), created: 1 })); await persist(); go("gabaritos"); });
  await P.p.click('[data-act=scan][data-id="gb20"]');
  check(await modalAberto(P.p, "até 10 questões"), "grátis: gabarito de 20 questões (feito no Pro) não corrige provas");
  await P.p.evaluate(async () => { S.data.gabaritos = S.data.gabaritos.filter((g) => g.id !== "gb20"); S.data.results.push(stamp({ id: "rq", gabId: "gb1", student: "Teste", answers: Array(10).fill(0), correct: 10, score: 10, created: Date.now() - 40 * 86400000 })); await persist(); S.resGab = "gb1"; S.resSec = "graficos"; go("resultados"); });
  check(await P.p.evaluate(() => S.resSec === "resumo"), "grátis: Resultados abrem no Resumo");
  await P.p.click("[data-sec=alunos]");
  check(await P.p.evaluate(() => S.resSec === "alunos" && document.querySelector("#modal").hidden), "grátis: a parte Alunos está liberada");
  await P.p.click("[data-sec=graficos]");
  check(await modalAberto(P.p, "Resumo e os Alunos"), "grátis: Gráficos pedem o plano Pro");
  await P.p.click("[data-sec=questoes]");
  check(await modalAberto(P.p, "Resumo e os Alunos"), "grátis: Questões pedem o plano Pro");
  await P.p.click("#rs-csv");
  check(await modalAberto(P.p, "planilha"), "grátis: planilha pede o plano Pro");
  await P.p.evaluate(async () => { S.data.results = S.data.results.filter((r) => r.id !== "rq"); await persist(); });
  await P.p.evaluate(async () => { for (let i = 0; i < 30; i++) S.data.results.push(stamp({ id: "r" + i, gabId: "gb1", student: "Aluno " + i, turma: "7A", answers: Array(10).fill(0), correct: 10, score: 10, created: Date.now() })); await persist(); go("corrigir"); });
  await P.p.click("#sc-cam");
  check(await modalAberto(P.p, "30 correções por mês"), "grátis: depois de 30 correções no mês, fotografar pede o plano Pro");
  await P.p.evaluate(() => go("conta"));
  check((await P.p.innerText("#view")).includes("30 de 30"), "aba Conta mostra o uso do mês no plano grátis");

  // ---- 3. aviso da Kiwify: token errado não muda nada ----
  const r401 = await enviarAviso(aviso("order_approved", { email: "bia@escola.com", pedido: "PED-9001", sub: "sub-9001" }), "token-errado");
  check(r401.status === 401 && M.tables.assinaturas.length === 0, "aviso com token errado é recusado e não muda nada");

  // ---- 4. compra aprovada → professora ativa no app ----
  const ate = new Date(Date.now() + 30 * DIA).toISOString();
  let r = await enviarAviso(aviso("order_approved", { email: "Bia@Escola.com", pedido: "PED-9001", sub: "sub-9001", ate }));
  const linha = M.tables.assinaturas[0] || {};
  check(r.status === 200 && linha.status === "ativa" && linha.email === "bia@escola.com" && linha.pedidos.includes("PED-9001"), "compra aprovada na Kiwify cria a assinatura no servidor");
  check(!JSON.stringify(M.tables.kiwify_eventos).includes("12345678900") && !JSON.stringify(M.tables.kiwify_eventos).includes("999999"), "o registro do aviso não guarda CPF nem telefone");
  await P.p.click("#pl-ativar");
  await P.p.fill("#at-email", "bia@escola.com"); await P.p.fill("#at-pedido", "PED-0000"); await P.p.click("#at-f button[type=submit]");
  await P.p.waitForSelector("#at-err:not([hidden])");
  check(!(await estado(P.p)).pro, "número do pedido errado não ativa");
  await P.p.fill("#at-pedido", "PED-9001"); await P.p.click("#at-f button[type=submit]");
  await P.p.waitForFunction(() => document.querySelector("#modal").hidden, null, { timeout: 30000 });
  e = await estado(P.p);
  check(e.pro && e.on && /Pro/.test(e.who) && M.tables.cofres.length === 2, "com e-mail e pedido certos vira Pro, começa a sincronizar e os dados sobem para o servidor");
  await P.p.evaluate(() => go("corrigir")); await P.p.click("#sc-cam");
  check(await P.p.evaluate(() => document.querySelector("#modal").hidden), "no Pro, o limite de correções some");
  await P.p.evaluate(() => { S.resGab = "gb1"; go("resultados"); }); await P.p.click("[data-sec=graficos]");
  check(await P.p.evaluate(() => S.resSec === "graficos" && document.querySelector("#modal").hidden && !!document.querySelector(".chart svg")), "no Pro, os Gráficos abrem");

  // ---- 5. atraso: continua Pro por 5 dias, com aviso ----
  await enviarAviso(aviso("subscription_late", { email: "bia@escola.com", sub: "sub-9001", statusSub: "unpaid", orderStatus: "" }));
  await syncNowP(P.p); await P.p.evaluate(() => go("gabaritos"));
  e = await estado(P.p);
  check(e.pro && e.on && (await P.p.innerText("#view")).includes("Pagamento da assinatura em atraso"), "pagamento atrasado: continua Pro e aparece o aviso para regularizar");
  M.tables.assinaturas[0].atrasada_desde = new Date(Date.now() - 6 * DIA).toISOString(); // passaram 6 dias
  await syncNowP(P.p);
  e = await estado(P.p);
  check(!e.pro && !e.on && e.gratis && e.n >= 30, "depois de 5 dias de atraso, perde o Pro sozinho (dados continuam no aparelho)");
  await P.p.evaluate(() => go("gabaritos"));
  check((await P.p.innerText("#view")).includes("Sua assinatura Pro terminou"), "aparece o aviso de que a assinatura terminou");

  // ---- 6. pagou (renovou): volta a ser Pro ----
  await enviarAviso(aviso("subscription_renewed", { email: "bia@escola.com", pedido: "PED-9002", sub: "sub-9001", ate: new Date(Date.now() + 31 * DIA).toISOString() }));
  await syncNowP(P.p);
  e = await estado(P.p);
  check(e.pro && e.on && M.tables.assinaturas[0].status === "ativa" && !M.tables.assinaturas[0].atrasada_desde, "pagamento renovado: volta a ser Pro e a sincronizar sozinho");

  // ---- 7. reembolso (aviso só com o número do pedido): perde o Pro ----
  await enviarAviso({ webhook_event_type: "order_refunded", order_id: "PED-9002", order_status: "refunded", Customer: { email: "bia@escola.com" }, Product: { product_id: "prod-corretor" } });
  await syncNowP(P.p);
  check(M.tables.assinaturas[0].status === "reembolsada" && !(await estado(P.p)).pro, "reembolso encontra a assinatura pelo número do pedido e corta o acesso");

  // ---- 8. cancelamento: vale até o fim do período pago ----
  await enviarAviso(aviso("order_approved", { email: "bia@escola.com", pedido: "PED-9003", sub: "sub-9001", ate: new Date(Date.now() + 20 * DIA).toISOString() }));
  await enviarAviso(aviso("subscription_canceled", { email: "bia@escola.com", sub: "sub-9001", statusSub: "canceled", ate: new Date(Date.now() + 20 * DIA).toISOString() }));
  await syncNowP(P.p);
  check((await estado(P.p)).pro && M.tables.assinaturas[0].status === "cancelada", "cancelamento: o Pro continua até o fim do período já pago");
  M.tables.assinaturas[0].valido_ate = new Date(Date.now() - DIA).toISOString();
  await syncNowP(P.p);
  check(!(await estado(P.p)).pro, "terminado o período pago da assinatura cancelada, perde o Pro");

  // ---- 9. outro produto da loja não libera o app ----
  M.kiwifyEnv.KIWIFY_PRODUTOS = "prod-corretor";
  const antes = M.tables.assinaturas.length;
  r = await enviarAviso(aviso("order_approved", { email: "aluno@curso.com", pedido: "PED-7777", sub: "sub-7777", produto: "prod-curso-quimica" }));
  check(r.status === 200 && M.tables.assinaturas.length === antes, "compra de outro produto da loja (um curso) é ignorada");

  // ---- 10. administração: cortesia ----
  const A = await device("admin");
  await criarConta(A.p, "Flávio", "flavio.moura", "senha-adm-123");
  M.admins.add(M.users.get(await A.p.evaluate(() => sync.email)).id);
  await syncNowP(A.p);
  e = await estado(A.p);
  check(e.pro && e.on, "administrador tem o Pro sem pagar");
  const Q = await device("testador");
  await criarConta(Q.p, "Caio", "caio.teste", "senha-caio-123");
  check(!(await estado(Q.p)).pro, "testador começa no grátis");
  await A.p.evaluate(() => go("conta")); await A.p.waitForSelector("#ad-f");
  await A.p.fill("#ad-user", "Caio.Teste"); await A.p.selectOption("#ad-dias", "30"); await A.p.fill("#ad-obs", "testador");
  await A.p.click("#ad-f button[type=submit]");
  await A.p.waitForFunction(() => document.querySelector("#toast").textContent.includes("liberado"), null, { timeout: 20000 });
  await syncNowP(Q.p);
  e = await estado(Q.p);
  check(e.pro && e.on, "administrador libera o Pro para um professor pelo usuário dele (cortesia de 30 dias)");
  await A.p.waitForSelector("[data-revogar]");
  check((await A.p.innerText("#ad-lista")).includes("bia@escola.com"), "o painel mostra as assinaturas recebidas da Kiwify");
  await A.p.click("[data-revogar]"); await A.p.click('[data-x="yes"]');
  await A.p.waitForFunction(() => document.querySelector("#toast").textContent.includes("revogada"), null, { timeout: 20000 });
  await syncNowP(Q.p);
  check(!(await estado(Q.p)).pro, "revogar a cortesia devolve o professor ao grátis");
  await A.p.fill("#ad-user", "nao.existe"); await A.p.click("#ad-f button[type=submit]");
  await A.p.waitForFunction(() => document.querySelector("#toast").textContent.includes("Não encontrei"), null, { timeout: 20000 });
  check(true, "usuário inexistente recebe aviso claro no painel");
  check((await P.p.evaluate(async () => { try { await api("/rest/v1/rpc/admin_painel", { method: "POST", body: {} }); return false; } catch { return true; } })), "quem não é administrador não acessa o painel");

  // ---- 10b. (1.7.2) professor perdeu a conta: a assinatura vai para a conta nova ----
  await enviarAviso(aviso("order_approved", { email: "bia@escola.com", pedido: "PED-9004", sub: "sub-9001", ate: new Date(Date.now() + 30 * DIA).toISOString() }));
  await syncNowP(P.p);
  check((await estado(P.p)).pro, "assinatura renovada para os próximos testes");
  const at = await Q.p.evaluate(async () => { const r = await api("/rest/v1/rpc/ativar_assinatura", { method: "POST", body: { p_email: "bia@escola.com", p_pedido: "PED-9001" } }); await atualizarPlano(); return r.ok; });
  await syncNowP(P.p);
  check(at && (await Q.p.evaluate(() => ehPro())) && !(await estado(P.p)).pro, "com e-mail e pedido da compra, a assinatura passa para a conta nova (e sai da antiga)");
  await A.p.evaluate(() => { go("conta"); }); await A.p.waitForSelector("[data-mover]");
  await A.p.click("[data-mover] >> nth=0"); await A.p.fill("#mv-user", "bia.souza"); await A.p.click("#mv-f button[type=submit]");
  await A.p.waitForFunction(() => document.querySelector("#toast").textContent.includes("movida"), null, { timeout: 20000 });
  await syncNowP(P.p); await Q.p.evaluate(() => atualizarPlano());
  check((await estado(P.p)).pro && !(await Q.p.evaluate(() => ehPro())), "administrador move a assinatura de volta pelo usuário (botão Mover)");
  const ck = await P.p.evaluate(async () => {
    const code = await criarChaveRec();
    const certa = await chaveConfere(code.toLowerCase().replace(/-/g, " ")), errada = await chaveConfere("AAAA-BBBB-CCCC-DDDD-EEEE");
    const agoraNao = precisaConferirChave(); S.data.rec.criada = Date.now() - 100 * 86400000; const depois = precisaConferirChave();
    return { certa, errada, agoraNao, depois, txt: textoChave(code).includes(code) };
  });
  check(ck.certa && !ck.errada, "“Conferir minha chave” aceita a chave certa (mesmo digitada diferente) e recusa a errada");
  check(!ck.agoraNao && ck.depois && ck.txt, "o app pede para conferir a chave depois de 90 dias; a mensagem para e-mail/WhatsApp leva a chave");

  // ---- 11. sem internet por mais de 7 dias, o Pro precisa ser confirmado ----
  await Q.p.evaluate(() => { S.data.prefs.plano = { plano: "pro", verificado: Date.now() - 8 * 86400000 }; });
  check(!(await Q.p.evaluate(() => ehPro())), "Pro guardado no aparelho vale até 7 dias sem confirmar com o servidor");

  check(errs.length === 0, `sem erros de JavaScript${errs.length ? ": " + errs.slice(0, 3).join(" | ") : ""}`);
  await browser.close();
  console.log(failures.length ? `\n${failures.length} falha(s).` : "\nTudo certo.");
  process.exit(failures.length ? 1 : 0);
})().catch((e) => { console.error(e); process.exit(1); });
