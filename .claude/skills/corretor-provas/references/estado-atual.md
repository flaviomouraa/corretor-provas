# Estado atual do Corretor de Provas

Atualize este arquivo ao terminar cada mudança (versão, data, o que mudou, pendências).

## Onde o app está publicado

| Onde | Endereço | Versão |
|---|---|---|
| APK Android (o professor usa este) | https://github.com/flaviomouraa/corretor-provas/releases (tag mais recente) | 1.6.1 (versionCode 12), assinado com a chave permanente; planos grátis/Pro (Kiwify) prontos mas dependentes da configuração no Supabase/Kiwify; antes: + chave de recuperação, cofre v3, Fale conosco, boas-vindas, aceite dos termos, páginas públicas |
| Site instalável / iPhone | https://flaviomouraa.github.io/corretor-provas/ | gerado de `docs/`; Pages **ativo** (confirmado em 29/10/2026) |
| Página no Claude | https://claude.ai/artifact/XXH4UAdMZHsmb9qsreS3U6 | mesmo código da versão atual, capacidades `db`, `downloads`, `user`; link compartilhado como "qualquer pessoa com o link" |
| Apresentação / Privacidade / Termos | https://flaviomouraa.github.io/corretor-provas/apresentacao/index.html (e /privacidade/, /termos/) | 1.5 |
| Código | https://github.com/flaviomouraa/corretor-provas (público, ramo `main`) | |

## Pendências

- **Supabase pausou** em 03/12/2026 (7 dias sem uso, plano grátis). Criado o despertador diário no GitHub Actions. Quando houver ~10 assinantes, sugerir o plano Pro do Supabase (US$ 25/mês: não pausa e tem backup diário).

- **Assinaturas (1.6, pedido de 03/12/2026):** código pronto e testado com Kiwify e Supabase simulados (30 testes). Falta: (1) professor rodar o `configurar.sql` de novo; (2) criar a função `kiwify` no Supabase e o segredo `KIWIFY_TOKEN`; (3) ~~produto na Kiwify~~ **criado** (mensal R$ 14,90, anual R$ 129,90; ver assinaturas.md); (4) configurar o webhook na Kiwify; (5) ~~links no app~~ feito na 1.6.1; (6) primeira compra/aviso de teste para confirmar os nomes dos campos do aviso. Depois do passo 1, liberar cortesia para os testadores (eles perdem a sincronização até isso).

- **Rodar de novo o `supabase/configurar.sql`** (1.5 acrescentou `recuperacao`, `recuperar_conta` e `sugestoes`). Sem isso: "Fale conosco" falha e a recuperação só funciona no próprio aparelho.
- ~~Chave de assinatura permanente~~: **feita** em 29/10/2026 (APK 1.5.2, `apk-11`). A 1.5.2 foi a última instalação que exigiu desinstalar; daqui em diante, atualizações instalam por cima.
- **Textos legais**: completar identificação do responsável (nome/CNPJ/e-mail) e revisar com advogado antes do lançamento amplo.
- **Plano comercial** (conversado em 29/10): etapa 1 feita na 1.5; próximas: teste com 10–30 professores, repositório privado + Cloudflare/Netlify, Play Store, plano Pro (Mercado Pago/Stripe), painel da coordenação.

- **Sincronização entre aparelhos**: **funcionando com o servidor real** desde 29/10/2026 (conta `flavio.moura` criada no site pelo PC, aba Conta mostrou "ativa"). Foi preciso desligar "Confirm email" e apagar o usuário pendente no Supabase. Falta confirmar que o professor entrou no celular com a mesma conta (Entrar, não Criar conta) e, se havia dados antigos só no celular, trouxe pelo backup (Conta → Restaurar backup, que junta).
- **Teste em aparelho real**: o APK e a leitura com fotos reais ainda não foram confirmados pelo professor. Se ele mandar uma foto que falhou, siga "Quando a leitura falha numa foto real" no SKILL.md.

## Histórico de pedidos do professor (o que ele valoriza)

1. App de celular que corrige provas pela câmera, com gabarito salvo e acessível só pelo professor.
2. Login com **usuário e senha**; cada professor com sua conta.
3. Marcadores **só em volta do cartão-resposta**, para colar a imagem do cartão em qualquer prova do Word.
4. Provas corrigidas **salvas para consultar depois**; **gráficos das notas da turma**.
5. "Não está lendo" → leitura mais tolerante + plano B de marcar os cantos manualmente. "Login some ao fechar" → armazenamento permanente.
6. Usar **sem conta Claude, como app de verdade** → PWA + **APK Android**. Perguntou do iPhone → PWA pelo Safari (APK não funciona no iOS).
7. Transformar o trabalho numa **skill** (esta) e mantê-la atualizada.
8. Versão 1.1: campos do cadastro não podem se sobrepor; **gabarito todo na vertical** ao marcar as respostas certas; **gráfico de pizza** em Resultados (notas por faixa / tipo de resposta).
9. "Gostei bastante do app": manter o visual e o funcionamento atuais.
10. Abrir o app no **computador** com os mesmos dados do celular → escolheu a opção de **sincronização própria** (Supabase, dados cifrados no aparelho).
11. 1.3: o app "dava zoom" em alguns momentos no celular → zoom desligado; opção de **mudar a cor do app** (6 cores + automático/claro/escuro, na aba Conta).
12. 1.3.1: **letras clarinhas dentro das bolinhas** do cartão-resposta, para facilitar a marcação dos alunos.
13. 1.4: **formato do cartão à escolha** no cadastro do gabarito (Colunas, Uma coluna, Horizontal, Blocos de 5), com prévia.
16. Vender **por assinatura na Kiwify** com controle de quem pagou e corte automático: grátis com limite + Pro, 5 dias de tolerância no atraso, e poder **liberar acesso gratuito** a quem quiser (painel de administração) → 1.6.
15. Quer tornar o app **comercial**: pediu a "etapa 1" (pronto para outros professores testarem) → 1.5.
17. 1.7 (03/12/2026), antes de ligar a Kiwify: **cor pastel por gabarito** (como bloco de notas, escolhida ao criar e editável pelo botão "Cor"; não muda o cartão impresso); **aba "Como usar"** (tutorial passo a passo pensado para pessoas idosas) com **tamanho das letras** (Normal/Grande/Muito grande); **Resultados redesenhados** (prova escolhida por cartões coloridos, turma em botões, partes Resumo/Alunos/Questões/Gráficos, resumo em linguagem simples, nota mínima, "precisam de atenção") e **mais gráficos** (acertos por questão, alternativas marcadas, acima × abaixo da mínima, comparar turmas, evolução de um aluno).
18. 1.7.1 (03/12/2026): plano grátis mais enxuto: **1 gabarito de até 10 questões** (30 correções/mês continuam) e, em Resultados, **só Resumo e Alunos**; Questões, Gráficos e a planilha CSV são do Pro (aparecem com o selo "Pro" e abrem a tela de assinatura). Gabarito de mais de 10 questões feito no Pro fica visível no grátis, mas não corrige provas novas. Os exemplos não têm limite.
19. 1.7.2 (03/12/2026): perguntou se dá para recuperar a senha sem a chave → escolheu **manter a privacidade total** (opção 2: sem cópia da chave no servidor). Feito: enviar a chave para o próprio **e-mail/WhatsApp** (links `mailto:`/`wa.me`, e "Outro app" com `navigator.share`), **"Conferir minha chave"** na Conta (compara com `S.data.rec.h`, nada sai do aparelho) e lembrete a cada 90 dias no login (`precisaConferirChave`; "Depois" adia 30 dias). Sem senha e sem chave: conta nova; a **assinatura passa para a conta nova** com e-mail + pedido (`ativar_assinatura` não exige mais conta vazia) e o administrador tem o botão **Mover** (`admin_transferir`). Exige rodar o `configurar.sql` de novo.
14. "Gostei bastante do resultado" (29/10/2026, sobre a 1.4): aprovou os 4 formatos, as cores e as letras nas bolinhas. Mantenha esse padrão de entrega (veja "Como entregar uma versão" no SKILL.md).

## Funcionalidades atuais (resumo)

- Criar conta: aceite dos termos → chave de recuperação → boas-vindas (explorar com exemplos ou começar do zero). "Esqueci a senha" com a chave. "Fale conosco" na entrada e na aba Conta.
- Contas locais com usuário e senha (PBKDF2 + AES-GCM); sai sozinho após 10 min sem uso; espera crescente após 3 senhas erradas.
- Gabaritos (1–100 questões, A–D ou A–E, valor da prova), respostas ocultas até tocar em "Ver respostas", preenchimento rápido digitando "ABDCE…".
- Cartão-resposta em 4 formatos (escolhido por gabarito): imagem PNG 300 dpi para o Word e folha A4 em PDF; código do gabarito impresso no cartão.
- Correção: foto (câmera ou galeria) → conferência com a imagem lida, toque para corrigir, aluno e turma, salvar e fotografar a próxima; plano B de marcar os cantos com zoom.
- Gabaritos com **cor pastel** opcional (`g.cor`: amarelo, rosa, azul, verde, lilás, laranja, menta; classes `nota-*` geradas em `notasCSS()`, variantes escuras próprias); botão "Cor" no cartão e seletor no editor.
- Resultados (1.7): cartões das provas (cor do gabarito, mais recente primeiro), botões de turma, 4 partes (`S.resSec`): **Resumo** (veredito ≥70% "foi bem", 50–70% "razoável", <50% "precisa de reforço"; medidor acima/abaixo; precisam de atenção; questões para revisar; nota mínima em `S.data.prefs.notaMin`, escala 0–10, padrão 6), **Alunos** (lista `.aluno[data-id]` que abre o cartão; por nome/por nota), **Questões** (barra de acerto, errada mais marcada; na ordem/difíceis primeiro), **Gráficos** (galeria `[data-graf]`, 9 gráficos com "Baixar gráfico": alunos, faixas, pizza, aprov, questoes, alternativas, turmas, evolucao, aluno). Planilha CSV com coluna "Situação".
- Aba **Como usar** (`renderAjuda`, lista `AJUDA`) e tamanho das letras (`lerAparencia().letra` → `data-letra` no `<html>`, também na aba Conta › Aparência).
- Conta: aparência (cor e claro/escuro, por aparelho), sincronização, backup criptografado (inclui imagens), restaurar, trocar senha, apagar conta.
- Exemplos (2 provas, 14 alunos da "6º B (exemplo)") em toda conta nova, com botão "Apagar exemplos".
