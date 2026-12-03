-- Corretor de Provas: configuração do servidor de sincronização (Supabase).
-- Cole tudo no SQL Editor do projeto e clique em Run. Pode rodar mais de uma vez.
-- O servidor guarda apenas dados já criptografados no aparelho do professor.

create table if not exists public.cofres (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  blob text not null,          -- cofre cifrado (AES-GCM) com gabaritos e notas
  t bigint not null,           -- momento da última gravação (ms)
  atualizado timestamptz not null default now()
);

create table if not exists public.imagens (
  user_id uuid not null default auth.uid() references auth.users (id) on delete cascade,
  id text not null,            -- id da prova corrigida
  iv text not null,
  ct text not null,            -- imagem do cartão cifrada
  primary key (user_id, id)
);

alter table public.cofres enable row level security;
alter table public.imagens enable row level security;

drop policy if exists "cada professor só vê o seu" on public.cofres;
create policy "cada professor só vê o seu" on public.cofres
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "cada professor só vê o seu" on public.imagens;
create policy "cada professor só vê o seu" on public.imagens
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

revoke all on public.cofres, public.imagens from anon;
grant select, insert, update, delete on public.cofres, public.imagens to authenticated;

-- ============================================================
-- Versão 1.5: chave de recuperação e mensagens dos professores
-- ============================================================
create extension if not exists pgcrypto with schema extensions;

-- resumo (hash) da chave de recuperação de cada professor; a chave em si nunca chega aqui
create table if not exists public.recuperacao (
  user_id uuid primary key default auth.uid() references auth.users (id) on delete cascade,
  verificador text not null,
  atualizado timestamptz not null default now()
);
alter table public.recuperacao enable row level security;
drop policy if exists "cada professor só vê o seu" on public.recuperacao;
create policy "cada professor só vê o seu" on public.recuperacao
  for all to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);
revoke all on public.recuperacao from anon;
grant select, insert, update, delete on public.recuperacao to authenticated;

-- "Esqueci a senha": confere o resumo da chave e define a nova senha de acesso ao servidor
create or replace function public.recuperar_conta(p_email text, p_verificador text, p_nova_senha text)
returns boolean language plpgsql security definer set search_path = public, auth, extensions as $$
declare u uuid;
begin
  if length(coalesce(p_nova_senha, '')) < 20 then return false; end if;
  select id into u from auth.users where email = lower(p_email);
  if u is null then return false; end if;
  if not exists (select 1 from public.recuperacao r
                 where r.user_id = u and r.verificador = encode(extensions.digest(p_verificador, 'sha256'), 'hex')) then
    return false;
  end if;
  update auth.users set encrypted_password = extensions.crypt(p_nova_senha, extensions.gen_salt('bf')) where id = u;
  return true;
end $$;
revoke all on function public.recuperar_conta(text, text, text) from public;
grant execute on function public.recuperar_conta(text, text, text) to anon, authenticated;

-- mensagens enviadas pelo botão "Fale conosco" (só entram; leia pelo Table Editor)
create table if not exists public.sugestoes (
  id bigint generated always as identity primary key,
  criada timestamptz not null default now(),
  tipo text not null default 'sugestao',
  texto text not null check (length(texto) between 1 and 4000),
  contato text check (length(contato) <= 120),
  versao text,
  aparelho text,
  user_id uuid default auth.uid()
);
alter table public.sugestoes enable row level security;
drop policy if exists "qualquer um pode enviar" on public.sugestoes;
create policy "qualquer um pode enviar" on public.sugestoes for insert to anon, authenticated with check (true);
grant insert on public.sugestoes to anon, authenticated;

-- ============================================================
-- Versão 1.6: plano grátis com limite + plano Pro (assinatura na Kiwify)
-- ============================================================
-- Quem administra o app (vê o painel e libera cortesias).
create table if not exists public.admins (
  user_id uuid primary key references auth.users (id) on delete cascade,
  criado timestamptz not null default now()
);
-- Assinaturas recebidas da Kiwify (preenchidas pela função "kiwify").
create table if not exists public.assinaturas (
  id text primary key,                 -- id da assinatura na Kiwify (ou "pedido:<id>")
  email text not null,                 -- e-mail de quem comprou
  nome text,
  status text not null,                -- ativa | atrasada | cancelada | reembolsada
  plano text,
  valido_ate timestamptz,              -- até quando o período pago vale
  atrasada_desde timestamptz,
  pedidos text[] not null default '{}',-- números de pedido, para o professor ativar no app
  produto text,
  user_id uuid references auth.users (id) on delete set null, -- conta do app vinculada
  atualizado timestamptz not null default now()
);
create index if not exists assinaturas_email on public.assinaturas (lower(email));
create index if not exists assinaturas_user on public.assinaturas (user_id);
-- Acesso Pro gratuito liberado pelo administrador.
create table if not exists public.cortesias (
  user_id uuid primary key references auth.users (id) on delete cascade,
  rotulo text,                         -- usuário do app, como o administrador digitou
  ate timestamptz,                     -- vazio = sem prazo
  obs text,
  por uuid,
  criada timestamptz not null default now()
);
-- Últimos avisos da Kiwify (sem CPF, telefone, endereço ou cartão), para conferência.
create table if not exists public.kiwify_eventos (
  id bigint generated always as identity primary key,
  recebido timestamptz not null default now(),
  tipo text,
  resultado text,
  payload jsonb
);
alter table public.admins enable row level security;
alter table public.assinaturas enable row level security;
alter table public.cortesias enable row level security;
alter table public.kiwify_eventos enable row level security;
revoke all on public.admins, public.assinaturas, public.cortesias, public.kiwify_eventos from anon, authenticated;

-- A conta tem o plano Pro? (administrador, cortesia válida ou assinatura em dia, com 5 dias de tolerância)
create or replace function public.tem_pro(u uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select u is not null and (
       exists (select 1 from public.admins where user_id = u)
    or exists (select 1 from public.cortesias where user_id = u and (ate is null or ate > now()))
    or exists (select 1 from public.assinaturas a where a.user_id = u and (
            (a.status = 'ativa' and (a.valido_ate is null or a.valido_ate > now() - interval '5 days'))
         or (a.status = 'atrasada' and coalesce(a.atrasada_desde, now()) > now() - interval '5 days')
         or (a.status = 'cancelada' and a.valido_ate > now()))));
$$;
revoke all on function public.tem_pro(uuid) from public;

-- O que o app consulta: plano, origem e datas.
create or replace function public.meu_plano() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare
  u uuid := auth.uid();
  adm boolean; c_ate timestamptz; tem_c boolean;
  a_status text; a_plano text; a_ate timestamptz; a_atraso timestamptz; a_email text;
begin
  if u is null then return jsonb_build_object('plano', 'gratis'); end if;
  adm := exists (select 1 from public.admins where user_id = u);
  select true, ate into tem_c, c_ate from public.cortesias where user_id = u and (ate is null or ate > now());
  select status, plano, valido_ate, atrasada_desde, email into a_status, a_plano, a_ate, a_atraso, a_email
    from public.assinaturas where user_id = u order by atualizado desc limit 1;
  return jsonb_build_object(
    'plano', case when public.tem_pro(u) then 'pro' else 'gratis' end,
    'admin', adm,
    'cortesia', case when tem_c then jsonb_build_object('ate', c_ate) end,
    'assinatura', case when a_status is not null then jsonb_build_object('status', a_status, 'plano', a_plano, 'valido_ate', a_ate,
        'atrasada_desde', a_atraso, 'email', a_email) end,
    'tolerancia_dias', 5,
    'agora', now());
end $$;
revoke all on function public.meu_plano() from public;
grant execute on function public.meu_plano() to authenticated;

-- O professor vincula a compra à conta do app com o e-mail da compra e o número do pedido.
-- Quem tem os dois é o comprador: se a assinatura estava em outra conta (ex.: perdeu a senha), ela passa para esta (1.7.2).
create or replace function public.ativar_assinatura(p_email text, p_pedido text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare u uuid := auth.uid(); n int;
begin
  if u is null or length(coalesce(trim(p_pedido), '')) < 4 then return jsonb_build_object('ok', false); end if;
  update public.assinaturas set user_id = u, atualizado = now()
   where lower(email) = lower(trim(p_email)) and trim(p_pedido) = any (pedidos);
  get diagnostics n = row_count;
  if n = 0 then return jsonb_build_object('ok', false); end if;
  return jsonb_build_object('ok', true) || public.meu_plano();
end $$;
revoke all on function public.ativar_assinatura(text, text) from public;
grant execute on function public.ativar_assinatura(text, text) to authenticated;

-- Painel de administração (só para quem está em "admins").
create or replace function public.admin_conceder(p_email_conta text, p_rotulo text, p_dias int, p_obs text) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then raise exception 'sem permissão'; end if;
  select id into v from auth.users where email = lower(p_email_conta);
  if v is null then return false; end if;
  insert into public.cortesias (user_id, rotulo, ate, obs, por)
  values (v, p_rotulo, case when coalesce(p_dias, 0) > 0 then now() + make_interval(days => p_dias) end, p_obs, auth.uid())
  on conflict (user_id) do update set rotulo = excluded.rotulo, ate = excluded.ate, obs = excluded.obs, por = excluded.por, criada = now();
  return true;
end $$;
create or replace function public.admin_revogar(p_user uuid) returns boolean
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then raise exception 'sem permissão'; end if;
  delete from public.cortesias where user_id = p_user;
  return found;
end $$;
-- Mover uma assinatura para outra conta do app (professor que perdeu a conta antiga).
create or replace function public.admin_transferir(p_assinatura text, p_email_conta text) returns boolean
language plpgsql security definer set search_path = public, auth as $$
declare v uuid;
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then raise exception 'sem permissão'; end if;
  select id into v from auth.users where email = lower(p_email_conta);
  if v is null then return false; end if;
  update public.assinaturas set user_id = v, atualizado = now() where id = p_assinatura;
  return found;
end $$;
revoke all on function public.admin_transferir(text, text) from public;
grant execute on function public.admin_transferir(text, text) to authenticated;
create or replace function public.admin_painel() returns jsonb
language plpgsql stable security definer set search_path = public as $$
begin
  if not exists (select 1 from public.admins where user_id = auth.uid()) then raise exception 'sem permissão'; end if;
  return jsonb_build_object(
    'cortesias', coalesce((select jsonb_agg(jsonb_build_object('user_id', user_id, 'rotulo', rotulo, 'ate', ate, 'obs', obs, 'criada', criada) order by criada desc)
                            from public.cortesias), '[]'::jsonb),
    'assinaturas', coalesce((select jsonb_agg(jsonb_build_object('id', id, 'email', email, 'nome', nome, 'status', status, 'plano', plano, 'valido_ate', valido_ate,
                                'atrasada_desde', atrasada_desde, 'vinculada', user_id is not null, 'pro', public.tem_pro(user_id), 'atualizado', atualizado) order by atualizado desc)
                            from public.assinaturas), '[]'::jsonb),
    'eventos', coalesce((select jsonb_agg(jsonb_build_object('recebido', recebido, 'tipo', tipo, 'resultado', resultado) order by recebido desc)
                            from (select * from public.kiwify_eventos order by recebido desc limit 15) e), '[]'::jsonb));
end $$;
revoke all on function public.admin_conceder(text, text, int, text), public.admin_revogar(uuid), public.admin_painel() from public;
grant execute on function public.admin_conceder(text, text, int, text), public.admin_revogar(uuid), public.admin_painel() to authenticated;

-- Sincronização e backup na nuvem são do plano Pro: ler e apagar o que é seu continua liberado sempre.
drop policy if exists "cada professor só vê o seu" on public.cofres;
drop policy if exists "ler o seu" on public.cofres;
drop policy if exists "apagar o seu" on public.cofres;
drop policy if exists "gravar se Pro" on public.cofres;
drop policy if exists "atualizar se Pro" on public.cofres;
create policy "ler o seu" on public.cofres for select to authenticated using (auth.uid() = user_id);
create policy "apagar o seu" on public.cofres for delete to authenticated using (auth.uid() = user_id);
create policy "gravar se Pro" on public.cofres for insert to authenticated with check (auth.uid() = user_id and public.tem_pro(auth.uid()));
create policy "atualizar se Pro" on public.cofres for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id and public.tem_pro(auth.uid()));
drop policy if exists "cada professor só vê o seu" on public.imagens;
drop policy if exists "ler o seu" on public.imagens;
drop policy if exists "apagar o seu" on public.imagens;
drop policy if exists "gravar se Pro" on public.imagens;
drop policy if exists "atualizar se Pro" on public.imagens;
create policy "ler o seu" on public.imagens for select to authenticated using (auth.uid() = user_id);
create policy "apagar o seu" on public.imagens for delete to authenticated using (auth.uid() = user_id);
create policy "gravar se Pro" on public.imagens for insert to authenticated with check (auth.uid() = user_id and public.tem_pro(auth.uid()));
create policy "atualizar se Pro" on public.imagens for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id and public.tem_pro(auth.uid()));

-- Administrador do app: a conta "flavio.moura" (o e-mail interno é derivado do usuário).
insert into public.admins (user_id)
select id from auth.users where email = 'u68f03617128105de69df0e69@corretor-provas.app'
on conflict do nothing;

-- ============================================================
-- Despertador: o GitHub chama esta função todo dia para o projeto gratuito não pausar.
-- Não lê nem grava nenhum dado.
-- ============================================================
create or replace function public.ping() returns timestamptz language sql stable as $$ select now() $$;
grant execute on function public.ping() to anon, authenticated;
