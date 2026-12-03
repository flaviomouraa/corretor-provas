# Planos e assinatura pela Kiwify (desde a 1.6)

## Regras do produto (decididas pelo professor em 03/12/2026)
- **Grátis:** 1 gabarito por vez, com até 10 questões (exemplos não contam nem têm limite), e 30 correções por mês (renova no dia 1º); em Resultados só Resumo e Alunos (Questões, Gráficos e planilha são Pro: `SECOES_PRO`, `gabLiberado(g)`, `assinarModal("questoes"|"resultados")`); dados só no aparelho (sem sincronizar).
- **Pro:** ilimitado + sincronização + backup na nuvem. Vem de: assinatura na **Kiwify**, **cortesia** dada pelo administrador, ou ser **administrador** (conta `flavio.moura`).
- **Atraso:** o Pro continua por **5 dias** depois que a Kiwify avisa o atraso. Cancelada: vale até o fim do período pago. Reembolso/chargeback: corta na hora.
- Ao perder o Pro **nada é apagado**: os dados continuam no aparelho, a cópia do servidor continua legível (só não aceita gravações novas) e tudo volta ao renovar.
- Sem internet, o Pro guardado no aparelho vale até 7 dias (`PLANO_OFFLINE_DIAS`).

## Produto na Kiwify (criado em 03/12/2026 pelo conector, com o preço aprovado pelo professor)
- Produto **"Corretor de Provas Pro"**, id `39a421c0-eec2-11f1-bb2e-415bbd4484b2` (é o valor de `KIWIFY_PRODUTOS`).
- Plano **Mensal R$ 14,90** (id `dbe4fc71-a1a9-4d46-be44-b8c64a4f862e`), checkout https://pay.kiwify.com.br/HEi4KZj
- Plano **Anual R$ 129,90**, até 12x (id `c73970c4-6a3f-4a60-bbc6-8e1fe837ad3e`), checkout https://pay.kiwify.com.br/ByOMyJl — o professor pediu "veja o desconto anual"; escolhido 27% (12 × 14,90 = 178,80).
- Pix Automático ligado; garantia de 7 dias. Página de vendas = apresentação do app.

## Peças
- **SQL** (`supabase/configurar.sql`, bloco 1.6): tabelas `admins`, `assinaturas` (id da assinatura Kiwify, e-mail, status ativa/atrasada/cancelada/reembolsada, valido_ate, atrasada_desde, pedidos[], user_id), `cortesias`, `kiwify_eventos` (avisos sem CPF/telefone/endereço/cartão). Funções: `tem_pro(uid)`, `meu_plano()`, `ativar_assinatura(email, pedido)`, `admin_conceder(email_interno, rotulo, dias, obs)`, `admin_revogar(user_id)`, `admin_painel()`. **Políticas de `cofres` e `imagens`: ler/apagar o seu sempre; gravar só com `tem_pro`.** O administrador é inserido pelo e-mail interno de `flavio.moura` (`u68f03617128105de69df0e69@corretor-provas.app`).
- **Receptor da Kiwify** (`supabase/functions/kiwify/index.ts`, JavaScript puro para testar no Node): confere `?token=` (ou `signature` = HMAC-SHA1 do corpo com o token), lê o aviso aceitando nomes alternativos de campos (`interpretar`), filtra por `KIWIFY_PRODUTOS`, grava em `assinaturas` com a chave de serviço e registra em `kiwify_eventos`. Reembolso que chega só com o número do pedido acha a assinatura pelo pedido. **Os nomes exatos dos campos da Kiwify não foram confirmados na documentação** (docs.kiwify.com.br bloqueado no ambiente): depois do primeiro aviso real, confira `kiwify_eventos` (ou o painel de administração → "Últimos avisos") e ajuste `interpretar` se algo vier como "só registrado".
- **App** (`index.html`, bloco "Planos"): `ehPro()`, `atualizarPlano()` (chama `meu_plano`; se a função não existe → `semPlanosNoServidor` e tudo segue liberado, como antes da 1.6), limites em "Novo gabarito", "Fotografar", "Escolher foto" e ao salvar correção; `assinarModal`, `ativarModal` (e-mail + pedido), `painelPlano`, `avisoPlano` (atraso/terminou), `painelAdmin`/`carregarAdmin` (cortesias pelo usuário do professor, lista de assinaturas, últimos avisos). `sync.gratis` = conta no servidor mas sem sincronizar. Links de compra em `KIWIFY_LINKS` (vazios = "As assinaturas abrem em breve").
- **Testes:** `scripts/testar_assinaturas.js` (30 casos: antes do SQL, grátis e limites, token errado, compra, ativação, atraso e corte, renovação, reembolso, cancelamento, outro produto, administração, 7 dias offline). O Supabase simulado está em `scripts/mock_supabase.js` (compartilhado com `testar_sincronizacao.js`) e roda o receptor de verdade.

## Configuração (o professor faz, com orientação)
1. Rodar de novo o `configurar.sql` no SQL Editor. **A partir daí, contas sem Pro param de sincronizar**: libere cortesia para os testadores no painel de administração.
2. Supabase → Edge Functions → criar `kiwify` colando `supabase/functions/kiwify/index.ts`; desligar "Verify JWT"; segredos `KIWIFY_TOKEN` (texto aleatório longo) e `KIWIFY_PRODUTOS` (id do produto de assinatura).
3. Kiwify → criar o produto de assinatura (pode ser pelo conector da Kiwify, **sempre com o preço confirmado pelo professor**) → Apps/Webhooks: URL `https://imkikvxszvxucdowyvyl.supabase.co/functions/v1/kiwify?token=<KIWIFY_TOKEN>`, produto do Corretor, eventos de compra aprovada, renovada, atrasada, cancelada, reembolso e chargeback.
4. Colocar os links de checkout em `KIWIFY_LINKS`, publicar e fazer uma compra de teste (ou usar o teste de webhook da Kiwify) e conferir em "Últimos avisos".

## Conta perdida (1.7.2)

Os dados não podem ser recuperados sem a senha ou a chave (criptografia de ponta a ponta; o professor escolheu assim). A assinatura, sim:
- o próprio professor, numa conta nova, usa **Conta › Já assinei: ativar** com o e-mail da compra e o número do pedido: `ativar_assinatura` move a assinatura para a conta atual (a antiga perde o Pro);
- ou o administrador usa **Mover** na tabela "Assinaturas da Kiwify" (`admin_transferir(p_assinatura, p_email_conta)`), informando o usuário da conta nova.
O número do pedido está no e-mail de confirmação da Kiwify; o vendedor também o encontra nas vendas da Kiwify pelo e-mail do comprador.
