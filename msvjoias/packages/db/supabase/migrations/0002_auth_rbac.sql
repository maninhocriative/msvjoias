create table if not exists public.user_access (
  user_id uuid primary key references auth.users(id) on delete cascade,
  role text not null default 'vendedor',
  permissions jsonb not null default '{}'::jsonb,
  approved boolean not null default false,
  active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  constraint user_access_role_check
    check (role in ('master_admin', 'admin', 'gerente', 'gestor', 'vendedor'))
);

create index if not exists idx_user_access_role on public.user_access(role);
create index if not exists idx_user_access_approved_active on public.user_access(approved, active);

insert into public.user_access (user_id, role, approved, active)
select
  p.id,
  case
    when lower(coalesce(p.role, '')) = 'admin' then 'master_admin'
    when lower(coalesce(p.role, '')) in ('gerente', 'gestor', 'vendedor') then lower(p.role)
    else 'vendedor'
  end,
  coalesce(p.approved, true),
  true
from public.profiles p
join auth.users u on u.id = p.id
on conflict (user_id) do nothing;

create or replace function public.handle_acium_auth_user()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  insert into public.profiles (id, full_name, phone, approved, role)
  values (
    new.id,
    coalesce(new.raw_user_meta_data ->> 'full_name', new.raw_user_meta_data ->> 'name', split_part(coalesce(new.email, new.phone, 'Usuario'), '@', 1)),
    new.phone,
    false,
    'vendedor'
  )
  on conflict (id) do update set
    full_name = coalesce(public.profiles.full_name, excluded.full_name),
    phone = coalesce(public.profiles.phone, excluded.phone);

  insert into public.user_access (user_id, role, approved, active)
  values (new.id, 'vendedor', false, true)
  on conflict (user_id) do nothing;
  return new;
end;
$$;

drop trigger if exists on_acium_auth_user_created on auth.users;
create trigger on_acium_auth_user_created
  after insert on auth.users
  for each row execute function public.handle_acium_auth_user();

alter table public.user_access enable row level security;

drop policy if exists user_access_read_own on public.user_access;
create policy user_access_read_own
  on public.user_access for select
  to authenticated
  using (auth.uid() = user_id);

grant select on public.user_access to authenticated;
revoke insert, update, delete on public.user_access from authenticated;
