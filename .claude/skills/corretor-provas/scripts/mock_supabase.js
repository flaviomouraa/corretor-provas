/*
 * Servidor que imita o Supabase do Corretor de Provas, para os testes:
 * Auth (cadastro, login, troca de senha), as tabelas com "cada um só vê o seu",
 * as funções SQL (recuperação, planos, administração) e a função "kiwify"
 * (o receptor de avisos da Kiwify, carregado do próprio arquivo do projeto).
 *
 *   const M = criarMock(raizDoProjeto); const porta = await ouvir(M);
 *
 * Opções de estado em M: tablesReady (SQL rodado?), semPlanos (SQL da 1.6 rodado?),
 * todosPro (todo mundo Pro, como antes da 1.6), admins, cortesias, tables.
 */
const http = require("http");
const path = require("path");
const crypto = require("crypto");
const { pathToFileURL } = require("url");

const DIA = 86400000;

function criarMock(root) {
  const M = {
    users: new Map(), tokens: new Map(), admins: new Set(), cortesias: new Map(),
    tables: { cofres: [], imagens: [], recuperacao: [], sugestoes: [], assinaturas: [], kiwify_eventos: [] },
    tablesReady: true, semPlanos: false, todosPro: true,
    apikey: "chave-publica-teste", service: "chave-servico-teste",
    kiwifyEnv: { KIWIFY_TOKEN: "token-kiwify-teste" }, base: null,
  };
  const keyOf = { cofres: (r) => r.user_id, imagens: (r) => r.user_id + "|" + r.id, recuperacao: (r) => r.user_id, assinaturas: (r) => r.id };
  const idPorEmail = (email) => { const x = M.users.get(String(email || "").toLowerCase()); return x ? x.id : null; };

  // mesma regra da função SQL tem_pro (tolerância de 5 dias)
  M.temPro = (u) => {
    if (!u) return false;
    if (M.todosPro || M.admins.has(u)) return true;
    const c = M.cortesias.get(u);
    if (c && (!c.ate || new Date(c.ate) > new Date())) return true;
    const agora = Date.now();
    return M.tables.assinaturas.some((a) => a.user_id === u && (
      (a.status === "ativa" && (!a.valido_ate || new Date(a.valido_ate).getTime() > agora - 5 * DIA)) ||
      (a.status === "atrasada" && new Date(a.atrasada_desde || agora).getTime() > agora - 5 * DIA) ||
      (a.status === "cancelada" && new Date(a.valido_ate).getTime() > agora)));
  };
  M.meuPlano = (u) => {
    const c = M.cortesias.get(u), cv = c && (!c.ate || new Date(c.ate) > new Date());
    const a = M.tables.assinaturas.filter((x) => x.user_id === u).sort((x, y) => (y.atualizado > x.atualizado ? 1 : -1))[0];
    return {
      plano: M.temPro(u) ? "pro" : "gratis", admin: M.admins.has(u),
      cortesia: cv ? { ate: c.ate || null } : null,
      assinatura: a ? { status: a.status, plano: a.plano, valido_ate: a.valido_ate, atrasada_desde: a.atrasada_desde, email: a.email } : null,
      tolerancia_dias: 5, agora: new Date().toISOString(),
    };
  };

  let kiwify = null;
  M.handler = (req, res) => {
    const cors = { "Access-Control-Allow-Origin": "*", "Access-Control-Allow-Headers": "*", "Access-Control-Allow-Methods": "GET,POST,PUT,DELETE,PATCH,OPTIONS" };
    const send = (code, body) => { res.writeHead(code, { ...cors, "content-type": "application/json" }); res.end(body === undefined ? "" : JSON.stringify(body)); };
    if (req.method === "OPTIONS") { res.writeHead(204, cors); return res.end(); }
    let raw = "";
    req.on("data", (c) => (raw += c));
    req.on("end", async () => {
      const u = new URL(req.url, "http://x");
      // função "kiwify": a Kiwify não manda apikey; quem confere é o token da própria função
      if (u.pathname === "/functions/v1/kiwify") {
        kiwify = kiwify || (await import(pathToFileURL(path.join(root, "supabase/functions/kiwify/index.ts")).href));
        const r = await kiwify.tratar(new Request("http://x" + req.url, { method: req.method, body: req.method === "POST" ? raw : undefined }), { ...M.kiwifyEnv, SUPABASE_URL: M.base, SUPABASE_SERVICE_ROLE_KEY: M.service });
        res.writeHead(r.status, { ...cors, "content-type": "application/json" }); return res.end(await r.text());
      }
      const servico = req.headers.apikey === M.service;
      if (req.headers.apikey !== M.apikey && !servico) return send(401, { message: "Invalid API key" });
      const body = raw ? JSON.parse(raw) : null;
      const uid = M.tokens.get((req.headers.authorization || "").replace("Bearer ", ""));
      const session = (id) => { const t = crypto.randomBytes(16).toString("hex"); M.tokens.set(t, id); return { access_token: t, expires_in: 3600, user: { id } }; };
      if (u.pathname === "/auth/v1/signup") {
        if (M.users.has(body.email)) return send(422, { code: 422, error_code: "user_already_exists", msg: "User already registered" });
        const id = crypto.randomUUID(); M.users.set(body.email, { id, password: body.password }); return send(200, session(id));
      }
      if (u.pathname === "/auth/v1/token") {
        const x = M.users.get(body.email);
        if (!x || x.password !== body.password) return send(400, { error_code: "invalid_credentials", msg: "Invalid login credentials" });
        return send(200, session(x.id));
      }
      if (u.pathname === "/auth/v1/user" && req.method === "PUT") {
        if (!uid) return send(401, { msg: "not logged in" });
        for (const x of M.users.values()) if (x.id === uid) x.password = body.password;
        return send(200, { id: uid });
      }
      const rpc = u.pathname.match(/^\/rest\/v1\/rpc\/(\w+)$/);
      if (rpc) {
        const f = rpc[1];
        if (f === "recuperar_conta") { // mesma lógica da função SQL
          if (!M.tablesReady) return send(404, { code: "PGRST202", message: "Could not find the function" });
          const x = M.users.get(String(body.p_email).toLowerCase()), h = crypto.createHash("sha256").update(body.p_verificador).digest("hex");
          if (!x || String(body.p_nova_senha).length < 20 || !M.tables.recuperacao.some((r) => r.user_id === x.id && r.verificador === h)) return send(200, false);
          x.password = body.p_nova_senha; return send(200, true);
        }
        if (!M.tablesReady || M.semPlanos) return send(404, { code: "PGRST202", message: `Could not find the function public.${f}` });
        if (!uid) return send(401, { message: "JWT required" });
        const admin = M.admins.has(uid);
        if (f === "meu_plano") return send(200, M.meuPlano(uid));
        if (f === "ativar_assinatura") {
          const a = M.tables.assinaturas.find((x) => x.email.toLowerCase() === String(body.p_email).trim().toLowerCase() && x.pedidos.includes(String(body.p_pedido).trim())); // quem tem e-mail e pedido leva a assinatura para a conta atual
          if (!a || String(body.p_pedido).trim().length < 4) return send(200, { ok: false });
          a.user_id = uid; a.atualizado = new Date().toISOString();
          return send(200, { ok: true, ...M.meuPlano(uid) });
        }
        if (f.startsWith("admin_") && !admin) return send(400, { code: "P0001", message: "sem permissão" });
        if (f === "admin_conceder") {
          const v = idPorEmail(body.p_email_conta); if (!v) return send(200, false);
          M.cortesias.set(v, { rotulo: body.p_rotulo, ate: body.p_dias > 0 ? new Date(Date.now() + body.p_dias * DIA).toISOString() : null, obs: body.p_obs, criada: new Date().toISOString() });
          return send(200, true);
        }
        if (f === "admin_transferir") {
          const v = idPorEmail(body.p_email_conta), a = M.tables.assinaturas.find((x) => x.id === body.p_assinatura);
          if (!v || !a) return send(200, false);
          a.user_id = v; a.atualizado = new Date().toISOString(); return send(200, true);
        }
        if (f === "admin_revogar") return send(200, M.cortesias.delete(body.p_user));
        if (f === "admin_painel") return send(200, {
          cortesias: [...M.cortesias].map(([user_id, c]) => ({ user_id, ...c })),
          assinaturas: M.tables.assinaturas.map((a) => ({ id: a.id, email: a.email, nome: a.nome, status: a.status, plano: a.plano, valido_ate: a.valido_ate, atrasada_desde: a.atrasada_desde, vinculada: !!a.user_id, pro: M.temPro(a.user_id), atualizado: a.atualizado })),
          eventos: M.tables.kiwify_eventos.slice(-15).reverse().map((e) => ({ recebido: e.recebido, tipo: e.tipo, resultado: e.resultado })),
        });
        return send(404, { code: "PGRST202", message: "Could not find the function" });
      }
      const m = u.pathname.match(/^\/rest\/v1\/(cofres|imagens|recuperacao|sugestoes|assinaturas|kiwify_eventos)$/);
      if (!m) return send(404, { message: "not found" });
      const tbl = m[1];
      if (!M.tablesReady) return send(404, { code: "PGRST205", message: `Could not find the table 'public.${tbl}' in the schema cache` });
      if (tbl === "sugestoes" && req.method === "POST") { M.tables.sugestoes.push({ ...body, user_id: uid || null }); return send(201); } // qualquer um envia, ninguém lê
      const filtros = [...u.searchParams].filter(([k]) => k !== "select" && k !== "on_conflict");
      const passa = (r) => filtros.every(([k, v]) => {
        if (v.startsWith("ov.")) { const lista = v.slice(3).replace(/^\{|\}$/g, "").split(",").map((x) => x.replace(/^"|"$/g, "")); return (r[k] || []).some((x) => lista.includes(x)); }
        return String(r[k]) === v.replace(/^eq\./, "");
      });
      if (servico) { // chave de serviço (usada só pela função "kiwify"): passa por cima das regras
        if (req.method === "GET") return send(200, M.tables[tbl].filter(passa));
        if (req.method === "POST") {
          if (tbl === "kiwify_eventos") { M.tables.kiwify_eventos.push({ ...body, recebido: new Date().toISOString() }); return send(201); }
          const k = keyOf[tbl](body), i = M.tables[tbl].findIndex((r) => keyOf[tbl](r) === k);
          if (i >= 0) M.tables[tbl][i] = { ...M.tables[tbl][i], ...body }; else M.tables[tbl].push(body);
          return send(201);
        }
      }
      if (["assinaturas", "kiwify_eventos"].includes(tbl)) return send(401, { code: "42501", message: "permission denied for table " + tbl });
      if (!uid) return send(401, { message: "JWT required" });
      const meu = (r) => r.user_id === uid && passa(r); // regra de acesso por linha
      if (req.method === "GET") return send(200, M.tables[tbl].filter(meu));
      if (req.method === "DELETE") { M.tables[tbl] = M.tables[tbl].filter((r) => !meu(r)); return send(204); }
      if (req.method === "POST") {
        if (body.user_id !== uid) return send(403, { code: "42501", message: "new row violates row-level security policy" });
        if ((tbl === "cofres" || tbl === "imagens") && !M.semPlanos && !M.temPro(uid)) return send(403, { code: "42501", message: `new row violates row-level security policy for table "${tbl}"` });
        const k = keyOf[tbl](body), i = M.tables[tbl].findIndex((r) => keyOf[tbl](r) === k);
        if (i >= 0) M.tables[tbl][i] = body; else M.tables[tbl].push(body);
        return send(201);
      }
      send(405, {});
    });
  };
  return M;
}
function ouvir(M) {
  return new Promise((r) => { const s = http.createServer(M.handler).listen(0, "127.0.0.1", () => { M.base = `http://127.0.0.1:${s.address().port}`; r(s.address().port); }); });
}
module.exports = { criarMock, ouvir };
