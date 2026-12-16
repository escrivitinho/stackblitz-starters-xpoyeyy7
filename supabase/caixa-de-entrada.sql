-- Caixa de entrada do MONEO: arquivos do banco enviados pelo Atalho do iPhone.
-- O Atalho chama moneo_inbox_put com a chave gerada em Configurações (o banco guarda só o SHA-256 dela).
-- Ao abrir, o MONEO pega os arquivos (moneo_inbox_claim), importa com as regras de sempre
-- e só apaga (moneo_inbox_done) depois que a importação foi gravada.
-- As tabelas não têm políticas de acesso: tudo passa pelas funções abaixo.

create table if not exists public.moneo_inbox_key (
  owner_id uuid primary key references auth.users(id) on delete cascade,
  key_hash text not null check (key_hash ~ '^[0-9a-f]{64}$'),
  created_at timestamptz not null default now()
);
alter table public.moneo_inbox_key enable row level security;

create table if not exists public.moneo_inbox (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  filename text not null,
  content text not null,
  size_bytes integer not null,
  created_at timestamptz not null default now(),
  claimed_at timestamptz
);
alter table public.moneo_inbox enable row level security;
create index if not exists moneo_inbox_owner_idx on public.moneo_inbox(owner_id, created_at);

-- Grava a impressão (SHA-256) de uma nova chave do Atalho. A chave anterior deixa de valer.
create or replace function public.moneo_inbox_set_key(p_key_hash text)
returns timestamptz language plpgsql security definer set search_path to '' as $$
declare v_created timestamptz;
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  if p_key_hash !~ '^[0-9a-f]{64}$' then raise exception 'Chave inválida'; end if;
  insert into public.moneo_inbox_key(owner_id, key_hash) values ((select auth.uid()), p_key_hash)
  on conflict (owner_id) do update set key_hash = excluded.key_hash, created_at = now()
  returning created_at into v_created;
  return v_created;
end; $$;

-- Desliga o Atalho: apaga a chave.
create or replace function public.moneo_inbox_revoke_key()
returns void language plpgsql security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  delete from public.moneo_inbox_key where owner_id = (select auth.uid());
end; $$;

-- Situação para a tela de Configurações.
create or replace function public.moneo_inbox_status()
returns jsonb language plpgsql security definer set search_path to '' as $$
declare v_owner uuid := (select auth.uid());
begin
  if v_owner is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  return jsonb_build_object(
    'key_created_at', (select created_at from public.moneo_inbox_key where owner_id = v_owner),
    'pending', (select count(*) from public.moneo_inbox where owner_id = v_owner)
  );
end; $$;

-- Chamado pelo Atalho, sem login: só aceita com a chave certa. Conteúdo em Base64, até 5 MB.
create or replace function public.moneo_inbox_put(p_key text, p_content text, p_filename text default null)
returns text language plpgsql security definer set search_path to '' as $$
declare
  v_owner uuid;
  v_content text;
  v_size integer;
begin
  if p_key is null or length(p_key) < 32 then raise exception 'Chave inválida'; end if;
  select owner_id into v_owner from public.moneo_inbox_key
   where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  if v_owner is null then raise exception 'Chave inválida'; end if;
  v_content := regexp_replace(coalesce(p_content, ''), '\s', '', 'g');
  if v_content = '' then raise exception 'Arquivo vazio'; end if;
  if length(v_content) > 7000000 then raise exception 'Arquivo acima de 5 MB'; end if;
  begin
    v_size := length(decode(v_content, 'base64'));
  exception when others then raise exception 'Conteúdo não está em Base64';
  end;
  if (select count(*) from public.moneo_inbox where owner_id = v_owner) >= 50 then
    raise exception 'Caixa de entrada cheia: abra o MONEO para importar';
  end if;
  insert into public.moneo_inbox(owner_id, filename, content, size_bytes)
  values (v_owner, left(coalesce(nullif(trim(p_filename), ''), 'arquivo'), 200), v_content, v_size);
  return 'Recebido pelo MONEO. Abra o app para importar.';
end; $$;

-- O MONEO pega os arquivos para importar. Reservados por 10 minutos: outra aba não importa os mesmos ao mesmo tempo.
create or replace function public.moneo_inbox_claim()
returns table(id uuid, filename text, content text, created_at timestamptz)
language plpgsql security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  return query
  update public.moneo_inbox i set claimed_at = now()
   where i.owner_id = (select auth.uid()) and (i.claimed_at is null or i.claimed_at < now() - interval '10 minutes')
  returning i.id, i.filename, i.content, i.created_at;
end; $$;

-- Apaga da caixa os arquivos já importados e gravados.
create or replace function public.moneo_inbox_done(p_ids uuid[])
returns integer language plpgsql security definer set search_path to '' as $$
declare v_count integer;
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  delete from public.moneo_inbox where owner_id = (select auth.uid()) and id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end; $$;

revoke all on function public.moneo_inbox_set_key(text), public.moneo_inbox_revoke_key(), public.moneo_inbox_status(),
  public.moneo_inbox_put(text, text, text), public.moneo_inbox_claim(), public.moneo_inbox_done(uuid[]) from public, anon, authenticated;
grant execute on function public.moneo_inbox_set_key(text), public.moneo_inbox_revoke_key(), public.moneo_inbox_status(),
  public.moneo_inbox_claim(), public.moneo_inbox_done(uuid[]) to authenticated;
grant execute on function public.moneo_inbox_put(text, text, text) to anon, authenticated;

-- Envio direto para o Atalho do iPhone: o corpo da requisição é o próprio arquivo (Content-Type: application/octet-stream)
-- e a chave vai no cabeçalho x-moneo-chave. Sem Base64 nem JSON no Atalho.
create or replace function public.moneo_inbox_upload(bytea)
returns text language plpgsql security definer set search_path to '' as $$
declare
  v_headers json := nullif(current_setting('request.headers', true), '')::json;
  v_key text := v_headers ->> 'x-moneo-chave';
begin
  if $1 is null or length($1) = 0 then raise exception 'Arquivo vazio: confira se o corpo da solicitação é o Arquivo'; end if;
  if length($1) > 5 * 1024 * 1024 then raise exception 'Arquivo acima de 5 MB'; end if;
  return public.moneo_inbox_put(v_key, encode($1, 'base64'),
    'Atalho ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
end; $$;

revoke all on function public.moneo_inbox_upload(bytea) from public, anon, authenticated;
grant execute on function public.moneo_inbox_upload(bytea) to anon, authenticated;

-- ===== Histórico dos envios (aplicado depois; substitui moneo_inbox_put, moneo_inbox_upload e moneo_inbox_done acima) =====
-- Histórico dos envios do Atalho: cada envio fica registrado ao chegar (inclusive os recusados, com o motivo)
-- e o MONEO anota o resultado da importação. Guarda os 30 últimos.
create table if not exists public.moneo_inbox_log (
  id uuid primary key default gen_random_uuid(),
  owner_id uuid not null references auth.users(id) on delete cascade,
  filename text not null,
  size_bytes integer,
  kind text,
  received_at timestamptz not null default now(),
  imported_at timestamptz,
  outcome text,
  error text
);
alter table public.moneo_inbox_log enable row level security;
create index if not exists moneo_inbox_log_owner_idx on public.moneo_inbox_log(owner_id, received_at desc);

-- Recebe o arquivo do Atalho. Não lança erro: responde "Não recebido: motivo" para o histórico guardar a tentativa.
create or replace function public.moneo_inbox_put(p_key text, p_content text, p_filename text default null)
returns text language plpgsql security definer set search_path to '' as $$
declare
  v_owner uuid;
  v_name text := left(coalesce(nullif(trim(p_filename), ''), 'arquivo'), 200);
  v_content text := regexp_replace(coalesce(p_content, ''), '\s', '', 'g');
  v_bytes bytea;
  v_kind text;
  v_error text;
  v_id uuid := gen_random_uuid();
begin
  if p_key is not null and length(p_key) >= 32 then
    select owner_id into v_owner from public.moneo_inbox_key where key_hash = encode(sha256(convert_to(p_key, 'UTF8')), 'hex');
  end if;
  if v_owner is null then
    -- App de um dono só: a tentativa recusada aparece no histórico dele.
    select user_id into v_owner from public.moneo_owner where (select count(*) from public.moneo_owner) = 1;
    if v_owner is not null then
      insert into public.moneo_inbox_log(id, owner_id, filename, error) values (v_id, v_owner, v_name, 'chave inválida');
      delete from public.moneo_inbox_log where owner_id = v_owner and id not in (select id from public.moneo_inbox_log where owner_id = v_owner order by received_at desc limit 30);
    end if;
    return 'Não recebido: chave inválida. Confira o cabeçalho x-moneo-chave.';
  end if;
  if v_content = '' then v_error := 'arquivo vazio; confira se o corpo da solicitação é o Arquivo';
  elsif length(v_content) > 7000000 then v_error := 'arquivo acima de 5 MB';
  else
    begin v_bytes := decode(v_content, 'base64'); exception when others then v_error := 'conteúdo não está em Base64'; end;
  end if;
  if v_bytes is not null then
    v_kind := case
      when substring(v_bytes from 1 for 5) = '\x255044462d'::bytea then 'PDF'
      when position('<OFX>'::bytea in v_bytes) > 0 or position('<ofx>'::bytea in v_bytes) > 0 then 'OFX'
      when position('date,title,amount'::bytea in substring(v_bytes from 1 for 40)) > 0 then 'CSV Nubank'
      else 'formato desconhecido' end;
  end if;
  if v_error is null and (select count(*) from public.moneo_inbox where owner_id = v_owner) >= 50 then
    v_error := 'caixa de entrada cheia; abra o MONEO para importar';
  end if;
  if v_error is null then
    insert into public.moneo_inbox(id, owner_id, filename, content, size_bytes) values (v_id, v_owner, v_name, v_content, length(v_bytes));
  end if;
  insert into public.moneo_inbox_log(id, owner_id, filename, size_bytes, kind, error) values (v_id, v_owner, v_name, length(v_bytes), v_kind, v_error);
  delete from public.moneo_inbox_log where owner_id = v_owner and id not in (select id from public.moneo_inbox_log where owner_id = v_owner order by received_at desc limit 30);
  if v_error is not null then return 'Não recebido: ' || v_error || '.'; end if;
  return 'Recebido pelo MONEO (' || v_kind || '). Abra o app para importar.';
end; $$;

-- Envio direto (arquivo no corpo, chave no cabeçalho x-moneo-chave).
create or replace function public.moneo_inbox_upload(bytea)
returns text language plpgsql security definer set search_path to '' as $$
begin
  return public.moneo_inbox_put(nullif(current_setting('request.headers', true), '')::json ->> 'x-moneo-chave',
    encode(coalesce($1, ''::bytea), 'base64'),
    'Atalho ' || to_char(now() at time zone 'America/Sao_Paulo', 'DD/MM HH24:MI'));
end; $$;

-- Apaga da caixa o que foi importado e gravado, anotando o resultado no histórico.
drop function if exists public.moneo_inbox_done(uuid[]);
create or replace function public.moneo_inbox_done(p_ids uuid[], p_results jsonb default '{}'::jsonb)
returns integer language plpgsql security definer set search_path to '' as $$
declare v_count integer;
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  update public.moneo_inbox_log set imported_at = now(), outcome = left(coalesce(p_results ->> id::text, 'importado'), 500)
   where owner_id = (select auth.uid()) and id = any(p_ids);
  delete from public.moneo_inbox where owner_id = (select auth.uid()) and id = any(p_ids);
  get diagnostics v_count = row_count;
  return v_count;
end; $$;

-- Últimos envios, para Configurações › Atalho do iPhone.
create or replace function public.moneo_inbox_log_list()
returns table(id uuid, filename text, size_bytes integer, kind text, received_at timestamptz, imported_at timestamptz, outcome text, error text, waiting boolean)
language plpgsql security definer set search_path to '' as $$
begin
  if (select auth.uid()) is null or not (select public.is_moneo_owner()) then raise exception 'Não autorizado'; end if;
  return query
  select l.id, l.filename, l.size_bytes, l.kind, l.received_at, l.imported_at, l.outcome, l.error,
         exists (select 1 from public.moneo_inbox i where i.id = l.id)
    from public.moneo_inbox_log l where l.owner_id = (select auth.uid()) order by l.received_at desc limit 30;
end; $$;

revoke all on function public.moneo_inbox_done(uuid[], jsonb), public.moneo_inbox_log_list() from public, anon, authenticated;
grant execute on function public.moneo_inbox_done(uuid[], jsonb), public.moneo_inbox_log_list() to authenticated;
revoke all on function public.moneo_inbox_put(text, text, text), public.moneo_inbox_upload(bytea) from public;
grant execute on function public.moneo_inbox_put(text, text, text), public.moneo_inbox_upload(bytea) to anon, authenticated;
