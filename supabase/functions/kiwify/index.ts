// Corretor de Provas: recebe os avisos (webhooks) da Kiwify e atualiza a tabela "assinaturas".
//
// Endereço para colar na Kiwify:
//   https://<projeto>.supabase.co/functions/v1/kiwify?token=<KIWIFY_TOKEN>
// Segredos da função (Supabase → Edge Functions → kiwify → Secrets):
//   KIWIFY_TOKEN     um texto longo e aleatório, o mesmo do endereço acima (e do "token" do webhook na Kiwify)
//   KIWIFY_PRODUTOS  opcional: ids dos produtos da Kiwify que liberam o Corretor, separados por vírgula
// SUPABASE_URL e SUPABASE_SERVICE_ROLE_KEY já existem nas funções do Supabase.
// Desligue "Verify JWT" nesta função: a Kiwify não envia login do Supabase.
//
// O código é JavaScript puro (válido como TypeScript) para poder ser testado fora do Supabase.

const DIA = 86400000;

/** Compara textos sem vazar tempo (para o token). */
function iguais(a, b) {
  a = String(a || ""); b = String(b || "");
  if (!a || a.length !== b.length) return false;
  let d = 0;
  for (let i = 0; i < a.length; i++) d |= a.charCodeAt(i) ^ b.charCodeAt(i);
  return d === 0;
}

async function hmacSha1Hex(chave, texto) {
  const k = await crypto.subtle.importKey("raw", new TextEncoder().encode(chave), { name: "HMAC", hash: "SHA-1" }, false, ["sign"]);
  const s = await crypto.subtle.sign("HMAC", k, new TextEncoder().encode(texto));
  return Array.from(new Uint8Array(s), (b) => b.toString(16).padStart(2, "0")).join("");
}

/** Primeiro valor não vazio entre vários caminhos possíveis (a Kiwify já usou nomes diferentes). */
function pegar(obj, ...caminhos) {
  for (const c of caminhos) {
    let v = obj;
    for (const parte of c.split(".")) v = v == null ? undefined : v[parte];
    if (v !== undefined && v !== null && v !== "") return v;
  }
  return null;
}

/** Copia o aviso tirando dados pessoais desnecessários (CPF, telefone, endereço, cartão, IP). */
function semDadosSensiveis(v) {
  if (Array.isArray(v)) return v.map(semDadosSensiveis);
  if (!v || typeof v !== "object") return v;
  const o = {};
  for (const [k, x] of Object.entries(v)) {
    if (/cpf|cnpj|document|phone|mobile|celular|telefone|address|endereco|street|zipcode|cep|card|cartao|ip$|^ip|instagram|birth/i.test(k)) continue;
    o[k] = semDadosSensiveis(x);
  }
  return o;
}

function dataOuNull(v) {
  if (!v) return null;
  const t = new Date(typeof v === "string" && /^\d{4}-\d{2}-\d{2} \d/.test(v) ? v.replace(" ", "T") + "-03:00" : v);
  return isNaN(t.getTime()) ? null : t.toISOString();
}

/** Lê o aviso e decide o que fazer com a assinatura. */
export function interpretar(p) {
  const evento = String(pegar(p, "webhook_event_type", "event", "type", "trigger") || "").toLowerCase();
  const pedidoStatus = String(pegar(p, "order_status", "status") || "").toLowerCase();
  const sub = pegar(p, "Subscription", "subscription") || {};
  const subStatus = String(pegar(sub, "status") || "").toLowerCase();
  const email = String(pegar(p, "Customer.email", "customer.email", "Customer.Email", "buyer.email", "email") || "").trim().toLowerCase();
  const nome = pegar(p, "Customer.full_name", "Customer.name", "customer.full_name", "customer.name", "buyer.name");
  const subId = pegar(p, "subscription_id", "Subscription.id", "subscription.id", "Subscription.subscription_id");
  const pedidos = [pegar(p, "order_id", "order.id", "id"), pegar(p, "order_ref", "order.ref", "reference")].filter(Boolean).map(String);
  const produto = String(pegar(p, "Product.product_id", "Product.id", "product.id", "product_id") || "");
  const plano = pegar(sub, "plan.name", "plan.frequency", "plan_name") || pegar(p, "plan.name", "plan_name");
  const frequencia = String(pegar(sub, "plan.frequency", "frequency") || "").toLowerCase();
  const ate = dataOuNull(pegar(sub, "customer_access.access_until", "access_until", "next_payment", "charges.future.0.charge_date", "current_period_end"));

  let acao = null; // "ativa" | "atrasada" | "cancelada" | "reembolsada" | null (só registrar)
  const tem = (...t) => t.some((x) => evento.includes(x));
  if (tem("refund", "reembols", "chargeback", "estorno") || ["refunded", "chargedback", "chargeback"].includes(pedidoStatus)) acao = "reembolsada";
  else if (tem("late", "atrasad", "overdue", "unpaid") || ["unpaid", "late", "overdue"].includes(subStatus)) acao = "atrasada";
  else if (tem("cancel") || ["canceled", "cancelled", "ended"].includes(subStatus)) acao = "cancelada";
  else if (tem("approved", "aprovad", "renewed", "renovad", "paid") || pedidoStatus === "paid" || pedidoStatus === "approved") acao = "ativa";

  const dias = /annual|anual|year/.test(frequencia) ? 366 : /semi|semestr/.test(frequencia) ? 184 : /quarter|trimestr/.test(frequencia) ? 92 : /bimonth|bimestr/.test(frequencia) ? 62 : /week|seman/.test(frequencia) ? 8 : 31;
  return { evento: evento || pedidoStatus || "desconhecido", acao, email, nome, subId: subId ? String(subId) : null, pedidos, produto, plano, ate, dias };
}

/** Trata uma requisição. `env` e `fetchFn` vêm de fora para poder testar sem o Supabase. */
export async function tratar(req, env, fetchFn = fetch) {
  if (req.method !== "POST") return new Response("ok", { status: 200 });
  const url = new URL(req.url);
  const corpo = await req.text();
  const token = env.KIWIFY_TOKEN;
  const assinatura = url.searchParams.get("signature");
  const autorizado = !!token && (iguais(url.searchParams.get("token"), token) || (assinatura && iguais(assinatura, await hmacSha1Hex(token, corpo))));
  if (!autorizado) return new Response(JSON.stringify({ ok: false, erro: "token inválido" }), { status: 401 });

  let p;
  try { p = JSON.parse(corpo); } catch { return new Response(JSON.stringify({ ok: false, erro: "json inválido" }), { status: 400 }); }

  const rest = async (caminho, opcoes = {}) => {
    const r = await fetchFn(env.SUPABASE_URL.replace(/\/+$/, "") + "/rest/v1/" + caminho, {
      ...opcoes,
      headers: { apikey: env.SUPABASE_SERVICE_ROLE_KEY, Authorization: "Bearer " + env.SUPABASE_SERVICE_ROLE_KEY, "Content-Type": "application/json", ...(opcoes.headers || {}) },
    });
    const txt = await r.text();
    if (!r.ok) throw new Error(`${caminho}: ${r.status} ${txt}`);
    return txt ? JSON.parse(txt) : null;
  };
  const registrar = (tipo, resultado) =>
    rest("kiwify_eventos", { method: "POST", headers: { Prefer: "return=minimal" }, body: JSON.stringify({ tipo, resultado, payload: semDadosSensiveis(p) }) }).catch(() => {});

  const d = interpretar(p);
  const produtos = String(env.KIWIFY_PRODUTOS || "").split(",").map((s) => s.trim()).filter(Boolean);
  if (produtos.length && d.produto && !produtos.includes(d.produto)) { await registrar(d.evento, "ignorado: outro produto"); return Response.json({ ok: true, ignorado: "produto" }); }
  if (!d.acao) { await registrar(d.evento, "só registrado"); return Response.json({ ok: true, acao: null }); }
  if (!d.email && !d.subId) { await registrar(d.evento, "sem e-mail nem assinatura"); return Response.json({ ok: true, acao: null }); }

  let id = d.subId;
  if (!id && d.pedidos.length) { // aviso só com o número do pedido (ex.: reembolso): acha a assinatura desse pedido
    const achou = await rest(`assinaturas?select=id&pedidos=ov.${encodeURIComponent("{" + d.pedidos.map((x) => `"${x}"`).join(",") + "}")}`);
    if (achou && achou[0]) id = achou[0].id;
  }
  id = id || "pedido:" + (d.pedidos[0] || d.email);
  const antes = (await rest(`assinaturas?select=*&id=eq.${encodeURIComponent(id)}`))[0] || null;
  const agora = new Date();
  const linha = {
    id,
    email: d.email || (antes && antes.email),
    nome: d.nome || (antes && antes.nome) || null,
    plano: d.plano || (antes && antes.plano) || null,
    produto: d.produto || (antes && antes.produto) || null,
    pedidos: Array.from(new Set([...(antes ? antes.pedidos : []), ...d.pedidos])),
    status: d.acao,
    valido_ate: antes ? antes.valido_ate : null,
    atrasada_desde: null,
    atualizado: agora.toISOString(),
  };
  if (d.acao === "ativa") linha.valido_ate = d.ate || new Date(agora.getTime() + d.dias * DIA).toISOString();
  if (d.acao === "atrasada") linha.atrasada_desde = (antes && antes.atrasada_desde) || agora.toISOString();
  if (d.acao === "cancelada") linha.valido_ate = d.ate || (antes && antes.valido_ate) || agora.toISOString();
  if (d.acao === "reembolsada") linha.valido_ate = agora.toISOString();

  await rest("assinaturas?on_conflict=id", { method: "POST", headers: { Prefer: "resolution=merge-duplicates,return=minimal" }, body: JSON.stringify(linha) });
  await registrar(d.evento, `${d.acao} (${id})`);
  return Response.json({ ok: true, acao: d.acao, id });
}

// No Supabase (Deno), atende as requisições; em testes (Node), só exporta as funções.
if (typeof Deno !== "undefined") {
  Deno.serve((req) => tratar(req, {
    KIWIFY_TOKEN: Deno.env.get("KIWIFY_TOKEN"),
    KIWIFY_PRODUTOS: Deno.env.get("KIWIFY_PRODUTOS"),
    SUPABASE_URL: Deno.env.get("SUPABASE_URL"),
    SUPABASE_SERVICE_ROLE_KEY: Deno.env.get("SUPABASE_SERVICE_ROLE_KEY"),
  }));
}
