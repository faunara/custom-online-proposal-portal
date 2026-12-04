-- VAJRA Phase 2 foundation
-- Additive migration: preserves the legacy proposal tables until the new application
-- is implemented and verified. Apply in a Supabase project after enabling Supabase Auth.

begin;

create table if not exists public.users (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null unique,
  display_name text,
  is_active boolean not null default true,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.roles (
  id smallserial primary key,
  name text not null unique check (name in ('admin', 'client'))
);

insert into public.roles(name) values ('admin'), ('client')
on conflict (name) do nothing;

create table if not exists public.user_roles (
  user_id uuid not null references public.users(id) on delete cascade,
  role_id smallint not null references public.roles(id) on delete restrict,
  assigned_by uuid references public.users(id) on delete set null,
  assigned_at timestamptz not null default now(),
  primary key (user_id, role_id)
);

create table if not exists public.admin_settings (
  setting_key text primary key,
  setting_value jsonb not null,
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.service_profiles (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique check (slug in ('web-development', 'cybersecurity')),
  title text not null,
  summary text not null default '',
  content jsonb not null default '{}'::jsonb,
  is_published boolean not null default false,
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.projects (
  id uuid primary key default gen_random_uuid(),
  service_profile_id uuid not null references public.service_profiles(id) on delete restrict,
  slug text not null unique,
  title text not null,
  summary text not null default '',
  case_study jsonb not null default '{}'::jsonb,
  demo_type text not null default 'case-study' check (demo_type in ('live-url','video','screenshots','case-study')),
  demo_url text,
  status text not null default 'draft' check (status in ('draft','published','unpublished','archived')),
  created_by uuid references public.users(id) on delete set null,
  updated_by uuid references public.users(id) on delete set null,
  published_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.project_assets (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  storage_key text not null unique,
  file_name text not null,
  media_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  scan_status text not null default 'pending' check (scan_status in ('pending','clean','rejected')),
  created_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.applications (
  id uuid primary key default gen_random_uuid(),
  reference_code text not null unique,
  client_id uuid references public.users(id) on delete set null,
  service_category text not null check (service_category in ('web-development','cybersecurity','not-sure')),
  applicant_name text not null,
  applicant_email text not null,
  project_title text not null,
  summary text not null,
  requirements text not null,
  budget_range text,
  timeline text,
  status text not null default 'new' check (status in ('new','under-review','need-more-information','qualified','proposal-discussion','in-progress','completed','not-proceeding','archived')),
  internal_notes text,
  assigned_admin_id uuid references public.users(id) on delete set null,
  consent_at timestamptz not null,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.application_files (
  id uuid primary key default gen_random_uuid(),
  application_id uuid not null references public.applications(id) on delete cascade,
  storage_key text not null unique,
  file_name text not null,
  media_type text not null,
  file_size_bytes bigint not null check (file_size_bytes > 0),
  scan_status text not null default 'pending' check (scan_status in ('pending','clean','rejected')),
  uploaded_by uuid references public.users(id) on delete set null,
  created_at timestamptz not null default now()
);

create table if not exists public.conversations (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.users(id) on delete restrict,
  application_id uuid references public.applications(id) on delete set null,
  status text not null default 'open' check (status in ('open','closed')),
  assigned_admin_id uuid references public.users(id) on delete set null,
  bot_enabled boolean not null default true,
  last_message_at timestamptz,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.messages (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  sender_type text not null check (sender_type in ('client','admin','bot','system')),
  sender_id uuid references public.users(id) on delete set null,
  body text not null check (length(body) between 1 and 10000),
  delivery_status text not null default 'stored' check (delivery_status in ('stored','queued','sent','failed')),
  created_at timestamptz not null default now()
);

create table if not exists public.handoff_events (
  id uuid primary key default gen_random_uuid(),
  conversation_id uuid not null references public.conversations(id) on delete cascade,
  event_type text not null check (event_type in ('requested','claimed','released','closed')),
  requested_at timestamptz,
  claimed_by uuid references public.users(id) on delete set null,
  claimed_at timestamptz,
  released_at timestamptz,
  reason text,
  created_at timestamptz not null default now()
);

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  recipient_admin_id uuid not null references public.users(id) on delete cascade,
  event_type text not null,
  destination text,
  status text not null default 'pending' check (status in ('pending','sent','failed')),
  provider_id text,
  attempts integer not null default 0 check (attempts >= 0),
  created_at timestamptz not null default now(),
  delivered_at timestamptz
);

create table if not exists public.chatbot_knowledge (
  id uuid primary key default gen_random_uuid(),
  title text not null,
  content text not null,
  category text not null,
  status text not null default 'draft' check (status in ('draft','approved','archived')),
  updated_by uuid references public.users(id) on delete set null,
  updated_at timestamptz not null default now()
);

create table if not exists public.audit_logs (
  id bigint generated always as identity primary key,
  actor_user_id uuid references public.users(id) on delete set null,
  action text not null,
  entity_type text not null,
  entity_id text,
  metadata jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now()
);

create index if not exists idx_user_roles_user on public.user_roles(user_id);
create index if not exists idx_projects_profile_status on public.projects(service_profile_id, status);
create index if not exists idx_applications_client_created on public.applications(client_id, created_at desc);
create index if not exists idx_applications_status_created on public.applications(status, created_at desc);
create index if not exists idx_conversations_client_last on public.conversations(client_id, last_message_at desc);
create index if not exists idx_messages_conversation_created on public.messages(conversation_id, created_at);
create index if not exists idx_notifications_recipient_status on public.notifications(recipient_admin_id, status, created_at desc);
create index if not exists idx_audit_actor_created on public.audit_logs(actor_user_id, created_at desc);

create or replace function public.is_admin()
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.user_roles ur
    join public.roles r on r.id = ur.role_id
    join public.users u on u.id = ur.user_id
    where ur.user_id = auth.uid() and r.name = 'admin' and u.is_active = true
  );
$$;

create or replace function public.owns_application(target_id uuid)
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.applications a
    where a.id = target_id and a.client_id = auth.uid()
  );
$$;

create or replace function public.owns_conversation(target_id uuid)
returns boolean language sql stable security definer
set search_path = public
as $$
  select exists (
    select 1 from public.conversations c
    where c.id = target_id and c.client_id = auth.uid()
  );
$$;

alter table public.users enable row level security;
alter table public.roles enable row level security;
alter table public.user_roles enable row level security;
alter table public.admin_settings enable row level security;
alter table public.service_profiles enable row level security;
alter table public.projects enable row level security;
alter table public.project_assets enable row level security;
alter table public.applications enable row level security;
alter table public.application_files enable row level security;
alter table public.conversations enable row level security;
alter table public.messages enable row level security;
alter table public.handoff_events enable row level security;
alter table public.notifications enable row level security;
alter table public.chatbot_knowledge enable row level security;
alter table public.audit_logs enable row level security;

-- Admins can manage operational data. Public visitors can read only published profiles/projects.
drop policy if exists users_self_or_admin_read on public.users;
create policy users_self_or_admin_read on public.users for select using (id = auth.uid() or public.is_admin());
drop policy if exists users_admin_update on public.users;
create policy users_admin_update on public.users for update using (public.is_admin()) with check (public.is_admin());

drop policy if exists roles_authenticated_read on public.roles;
create policy roles_authenticated_read on public.roles for select to authenticated using (true);
drop policy if exists user_roles_self_or_admin_read on public.user_roles;
create policy user_roles_self_or_admin_read on public.user_roles for select to authenticated using (user_id = auth.uid() or public.is_admin());
drop policy if exists user_roles_admin_manage on public.user_roles;
create policy user_roles_admin_manage on public.user_roles for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists admin_settings_admin_all on public.admin_settings;
create policy admin_settings_admin_all on public.admin_settings for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists service_profiles_public_read on public.service_profiles;
create policy service_profiles_public_read on public.service_profiles for select using (is_published = true or public.is_admin());
drop policy if exists service_profiles_admin_all on public.service_profiles;
create policy service_profiles_admin_all on public.service_profiles for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists projects_public_read on public.projects;
create policy projects_public_read on public.projects for select using (status = 'published' or public.is_admin());
drop policy if exists projects_admin_all on public.projects;
create policy projects_admin_all on public.projects for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists project_assets_public_clean_read on public.project_assets;
create policy project_assets_public_clean_read on public.project_assets for select using (scan_status = 'clean' and exists (select 1 from public.projects p where p.id = project_id and p.status = 'published') or public.is_admin());
drop policy if exists project_assets_admin_all on public.project_assets;
create policy project_assets_admin_all on public.project_assets for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists applications_client_or_admin_read on public.applications;
create policy applications_client_or_admin_read on public.applications for select to authenticated using (client_id = auth.uid() or public.is_admin());
drop policy if exists applications_client_insert on public.applications;
create policy applications_client_insert on public.applications for insert to authenticated with check (client_id = auth.uid() and status = 'new' and internal_notes is null);
drop policy if exists applications_admin_update on public.applications;
create policy applications_admin_update on public.applications for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists application_files_client_or_admin_read on public.application_files;
create policy application_files_client_or_admin_read on public.application_files for select to authenticated using (public.is_admin() or public.owns_application(application_id));
drop policy if exists application_files_admin_manage on public.application_files;
create policy application_files_admin_manage on public.application_files for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists conversations_client_or_admin_read on public.conversations;
create policy conversations_client_or_admin_read on public.conversations for select to authenticated using (client_id = auth.uid() or public.is_admin());
drop policy if exists conversations_client_insert on public.conversations;
create policy conversations_client_insert on public.conversations for insert to authenticated with check (client_id = auth.uid());
drop policy if exists conversations_admin_update on public.conversations;
create policy conversations_admin_update on public.conversations for update to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists messages_participant_read on public.messages;
create policy messages_participant_read on public.messages for select to authenticated using (public.is_admin() or public.owns_conversation(conversation_id));
drop policy if exists messages_participant_insert on public.messages;
create policy messages_participant_insert on public.messages for insert to authenticated with check (
  public.is_admin() or (
    sender_type = 'client' and sender_id = auth.uid() and public.owns_conversation(conversation_id)
  )
);

drop policy if exists handoff_admin_read on public.handoff_events;
create policy handoff_admin_read on public.handoff_events for select to authenticated using (public.is_admin());
drop policy if exists handoff_admin_insert on public.handoff_events;
create policy handoff_admin_insert on public.handoff_events for insert to authenticated with check (public.is_admin());

drop policy if exists notifications_admin_all on public.notifications;
create policy notifications_admin_all on public.notifications for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists chatbot_knowledge_admin_all on public.chatbot_knowledge;
create policy chatbot_knowledge_admin_all on public.chatbot_knowledge for all to authenticated using (public.is_admin()) with check (public.is_admin());

drop policy if exists audit_logs_admin_read on public.audit_logs;
create policy audit_logs_admin_read on public.audit_logs for select to authenticated using (public.is_admin());
drop policy if exists audit_logs_admin_insert on public.audit_logs;
create policy audit_logs_admin_insert on public.audit_logs for insert to authenticated with check (public.is_admin());

-- No admin accounts are seeded here. Add only the two approved admin users after
-- their email addresses are confirmed and their Supabase Auth accounts are created.
commit;
