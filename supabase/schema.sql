-- ─────────────────────────────────────────────────────────────
-- 〈적월야〉 Supabase 스키마
--   Supabase 대시보드 → SQL Editor 에 이 파일 전체를 붙여넣고 Run 하세요.
--   여러 번 실행해도 안전하도록(재실행 가능) 작성했습니다.
-- ─────────────────────────────────────────────────────────────

-- 1) 프로필 ─ 크레딧 · 호감도 · 유저노트 · 해금한 컷신
create table if not exists public.profiles (
  id            uuid primary key references auth.users (id) on delete cascade,
  credits       int         not null default 30,
  affinity      int         not null default 8,
  user_note     text        not null default '',
  unlocked_cuts text[]      not null default '{}',
  updated_at    timestamptz not null default now()
);

-- 2) 대화 기록 ─ 캐릭터별 한 줄씩
create table if not exists public.messages (
  id           bigserial primary key,
  user_id      uuid        not null references auth.users (id) on delete cascade,
  character_id text        not null default 'lee-heon',
  role         text        not null,
  content      text        not null,
  mood         text,
  created_at   timestamptz not null default now()
);

create index if not exists messages_user_created_idx
  on public.messages (user_id, created_at desc);

-- updated_at 자동 갱신
create or replace function public.touch_updated_at()
returns trigger
language plpgsql
as $$
begin
  new.updated_at = now();
  return new;
end;
$$;

drop trigger if exists profiles_touch_updated_at on public.profiles;
create trigger profiles_touch_updated_at
  before update on public.profiles
  for each row execute function public.touch_updated_at();

-- ─────────────────────────────────────────────────────────────
-- 3) RLS ─ 로그인한 본인 행만 읽고 쓸 수 있다
-- ─────────────────────────────────────────────────────────────
alter table public.profiles enable row level security;
alter table public.messages enable row level security;

drop policy if exists "profiles_select_own" on public.profiles;
create policy "profiles_select_own" on public.profiles
  for select to authenticated using (auth.uid() = id);

drop policy if exists "profiles_insert_own" on public.profiles;
create policy "profiles_insert_own" on public.profiles
  for insert to authenticated with check (auth.uid() = id);

drop policy if exists "profiles_update_own" on public.profiles;
create policy "profiles_update_own" on public.profiles
  for update to authenticated using (auth.uid() = id) with check (auth.uid() = id);

drop policy if exists "profiles_delete_own" on public.profiles;
create policy "profiles_delete_own" on public.profiles
  for delete to authenticated using (auth.uid() = id);

drop policy if exists "messages_select_own" on public.messages;
create policy "messages_select_own" on public.messages
  for select to authenticated using (auth.uid() = user_id);

drop policy if exists "messages_insert_own" on public.messages;
create policy "messages_insert_own" on public.messages
  for insert to authenticated with check (auth.uid() = user_id);

drop policy if exists "messages_update_own" on public.messages;
create policy "messages_update_own" on public.messages
  for update to authenticated using (auth.uid() = user_id) with check (auth.uid() = user_id);

drop policy if exists "messages_delete_own" on public.messages;
create policy "messages_delete_own" on public.messages
  for delete to authenticated using (auth.uid() = user_id);

-- ─────────────────────────────────────────────────────────────
-- 4) 가입 시 프로필 자동 생성 ─ 30크레딧 · 호감도 8%
-- ─────────────────────────────────────────────────────────────
create or replace function public.handle_new_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, credits, affinity)
  values (new.id, 30, 8)
  on conflict (id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_auth_user_created on auth.users;
create trigger on_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_new_user();

-- (이미 가입한 계정이 있다면) 프로필이 없는 사용자만 채워 넣는다.
insert into public.profiles (id)
select u.id from auth.users u
  left join public.profiles p on p.id = u.id
 where p.id is null
on conflict (id) do nothing;
