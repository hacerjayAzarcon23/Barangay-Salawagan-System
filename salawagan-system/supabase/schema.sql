create table if not exists public.app_state (
  id text primary key check (id = 'main'),
  payload jsonb not null,
  version bigint not null default 0,
  updated_at timestamptz not null default now()
);

create table if not exists public.app_auth_users (
  user_id text primary key,
  login_email text,
  login_username text,
  password_hash text not null,
  password_salt text not null,
  role text not null,
  status text,
  is_active boolean not null default true,
  updated_at timestamptz not null default now()
);

create unique index if not exists app_auth_users_email_unique
  on public.app_auth_users (lower(login_email))
  where login_email is not null;

create unique index if not exists app_auth_users_username_unique
  on public.app_auth_users (lower(login_username))
  where login_username is not null;

alter table public.app_state enable row level security;
alter table public.app_auth_users enable row level security;

revoke all on public.app_state from anon, authenticated;
revoke all on public.app_auth_users from anon, authenticated;
grant all on public.app_state to service_role;
grant all on public.app_auth_users to service_role;
