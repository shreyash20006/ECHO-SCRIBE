-- ============================================================================
-- ECHO SCRIBE — Centralized Admin Theme Control + High-Concurrency Indexes
-- 1. Global versioned appearance configuration & audit history (Admin-only write)
-- 2. Composite indexes across hot marketplace & notification queries
-- ============================================================================

-- 1. Singleton published global appearance configuration
create table if not exists public.global_theme_settings (
  id smallint primary key default 1 check (id = 1),
  version integer not null default 1 check (version >= 1),
  mode text not null default 'dark' check (mode in ('dark', 'light')),
  accent_color text not null default '#B6F20D' check (accent_color ~ '^#[0-9A-Fa-f]{6}$'),
  background_color text not null default '#0A0A0A' check (background_color ~ '^#[0-9A-Fa-f]{6}$'),
  surface_color text not null default '#171817' check (surface_color ~ '^#[0-9A-Fa-f]{6}$'),
  card_color text not null default '#222522' check (card_color ~ '^#[0-9A-Fa-f]{6}$'),
  text_primary text not null default '#F5F5F0' check (text_primary ~ '^#[0-9A-Fa-f]{6}$'),
  text_secondary text not null default '#92978F' check (text_secondary ~ '^#[0-9A-Fa-f]{6}$'),
  border_color text not null default '#343834' check (border_color ~ '^#[0-9A-Fa-f]{6}$'),
  border_radius text not null default 'standard' check (border_radius in ('compact', 'standard', 'rounded')),
  typography_scale text not null default 'default' check (typography_scale in ('compact', 'default', 'comfortable')),
  layout_density text not null default 'comfortable' check (layout_density in ('compact', 'comfortable', 'spacious')),
  nav_style text not null default 'sidebar-pill' check (nav_style in ('sidebar-pill', 'minimal-border', 'high-contrast')),
  mobile_nav_style text not null default 'bottom-bar' check (mobile_nav_style in ('bottom-bar', 'floating-pill')),
  portal_tagline text not null default 'Student to student. On campus.' check (length(portal_tagline) between 3 and 80),
  updated_by uuid references auth.users(id),
  updated_at timestamptz not null default now()
);

insert into public.global_theme_settings (id)
values (1)
on conflict (id) do nothing;

alter table public.global_theme_settings enable row level security;

drop policy if exists global_theme_settings_public_read on public.global_theme_settings;
create policy global_theme_settings_public_read
  on public.global_theme_settings
  for select
  to anon, authenticated
  using (true);

grant select on public.global_theme_settings to anon, authenticated;
revoke insert, update, delete on public.global_theme_settings from anon, authenticated;

-- 2. Immutable revision history (Admin-only readable, written via RPCs)
create table if not exists public.global_theme_revisions (
  id uuid primary key default gen_random_uuid(),
  version integer not null unique check (version >= 1),
  previous_version integer,
  action_type text not null check (action_type in ('seed', 'publish', 'rollback')),
  restored_from_version integer,
  change_note text not null default '',
  config jsonb not null,
  actor_id uuid references auth.users(id),
  actor_email text not null default '',
  created_at timestamptz not null default now()
);

create index if not exists global_theme_revisions_version_desc_idx
  on public.global_theme_revisions(version desc);

alter table public.global_theme_revisions enable row level security;

drop policy if exists global_theme_revisions_admin_read on public.global_theme_revisions;
create policy global_theme_revisions_admin_read
  on public.global_theme_revisions
  for select
  to authenticated
  using (private.is_admin());

grant select on public.global_theme_revisions to authenticated;
revoke select on public.global_theme_revisions from anon;
revoke insert, update, delete on public.global_theme_revisions from anon, authenticated;

insert into public.global_theme_revisions (version, previous_version, action_type, change_note, config, actor_email)
select
  s.version,
  null,
  'seed',
  'Default ECHO SCRIBE Premium Dark design tokens',
  jsonb_build_object(
    'mode', s.mode,
    'accentColor', s.accent_color,
    'backgroundColor', s.background_color,
    'surfaceColor', s.surface_color,
    'cardColor', s.card_color,
    'textPrimary', s.text_primary,
    'textSecondary', s.text_secondary,
    'borderColor', s.border_color,
    'borderRadius', s.border_radius,
    'typographyScale', s.typography_scale,
    'layoutDensity', s.layout_density,
    'navStyle', s.nav_style,
    'mobileNavStyle', s.mobile_nav_style,
    'portalTagline', s.portal_tagline
  ),
  'system'
from public.global_theme_settings s
where s.id = 1
on conflict (version) do nothing;

-- 3. Strict validation helper (prevents CSS/JS injection & invalid tokens)
create or replace function private.validate_hex_color(p_value text, p_field text)
returns text
language plpgsql
immutable
as $$
declare
  v_clean text := upper(trim(coalesce(p_value, '')));
begin
  if v_clean !~ '^#[0-9A-F]{6}$' then
    raise exception 'Invalid hex color for %', p_field;
  end if;
  return v_clean;
end;
$$;

-- 4. Publish new global theme (Admin-only + optimistic version lock)
create or replace function public.admin_publish_global_theme(
  p_expected_version integer,
  p_config jsonb,
  p_change_note text default 'Updated global theme configuration'
)
returns public.global_theme_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_email text := '';
  v_cur public.global_theme_settings%rowtype;
  v_next public.global_theme_settings%rowtype;
  v_next_version integer;
  v_mode text := lower(trim(coalesce(p_config->>'mode', 'dark')));
  v_accent text := private.validate_hex_color(p_config->>'accentColor', 'accentColor');
  v_bg text := private.validate_hex_color(p_config->>'backgroundColor', 'backgroundColor');
  v_surface text := private.validate_hex_color(p_config->>'surfaceColor', 'surfaceColor');
  v_card text := private.validate_hex_color(p_config->>'cardColor', 'cardColor');
  v_text_primary text := private.validate_hex_color(p_config->>'textPrimary', 'textPrimary');
  v_text_secondary text := private.validate_hex_color(p_config->>'textSecondary', 'textSecondary');
  v_border text := private.validate_hex_color(p_config->>'borderColor', 'borderColor');
  v_radius text := lower(trim(coalesce(p_config->>'borderRadius', 'standard')));
  v_typo text := lower(trim(coalesce(p_config->>'typographyScale', 'default')));
  v_density text := lower(trim(coalesce(p_config->>'layoutDensity', 'comfortable')));
  v_nav_style text := lower(trim(coalesce(p_config->>'navStyle', 'sidebar-pill')));
  v_mobile_nav text := lower(trim(coalesce(p_config->>'mobileNavStyle', 'bottom-bar')));
  v_tagline text := regexp_replace(trim(coalesce(p_config->>'portalTagline', 'Student to student. On campus.')), '[<>{};]', '', 'g');
  v_note text := left(trim(coalesce(p_change_note, 'Published global appearance update')), 240);
  v_snapshot jsonb;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  if v_mode not in ('dark', 'light') then
    raise exception 'Invalid theme mode';
  end if;
  if v_radius not in ('compact', 'standard', 'rounded') then
    raise exception 'Invalid border radius preset';
  end if;
  if v_typo not in ('compact', 'default', 'comfortable') then
    raise exception 'Invalid typography scale';
  end if;
  if v_density not in ('compact', 'comfortable', 'spacious') then
    raise exception 'Invalid layout density';
  end if;
  if v_nav_style not in ('sidebar-pill', 'minimal-border', 'high-contrast') then
    raise exception 'Invalid navigation style';
  end if;
  if v_mobile_nav not in ('bottom-bar', 'floating-pill') then
    raise exception 'Invalid mobile navigation style';
  end if;
  if length(v_tagline) < 3 or length(v_tagline) > 80 then
    v_tagline := 'Student to student. On campus.';
  end if;

  select * into v_cur
  from public.global_theme_settings
  where id = 1
  for update;

  if not found then
    raise exception 'Global theme settings row missing';
  end if;

  if p_expected_version is null or v_cur.version <> p_expected_version then
    raise exception 'Theme version conflict: current version is %, please refresh before publishing', v_cur.version;
  end if;

  select coalesce(u.email, '') into v_actor_email
  from auth.users u
  where u.id = v_actor_id;

  v_next_version := v_cur.version + 1;

  update public.global_theme_settings
  set version = v_next_version,
      mode = v_mode,
      accent_color = v_accent,
      background_color = v_bg,
      surface_color = v_surface,
      card_color = v_card,
      text_primary = v_text_primary,
      text_secondary = v_text_secondary,
      border_color = v_border,
      border_radius = v_radius,
      typography_scale = v_typo,
      layout_density = v_density,
      nav_style = v_nav_style,
      mobile_nav_style = v_mobile_nav,
      portal_tagline = v_tagline,
      updated_by = v_actor_id,
      updated_at = now()
  where id = 1
  returning * into v_next;

  v_snapshot := jsonb_build_object(
    'mode', v_mode,
    'accentColor', v_accent,
    'backgroundColor', v_bg,
    'surfaceColor', v_surface,
    'cardColor', v_card,
    'textPrimary', v_text_primary,
    'textSecondary', v_text_secondary,
    'borderColor', v_border,
    'borderRadius', v_radius,
    'typographyScale', v_typo,
    'layoutDensity', v_density,
    'navStyle', v_nav_style,
    'mobileNavStyle', v_mobile_nav,
    'portalTagline', v_tagline
  );

  insert into public.global_theme_revisions (
    version, previous_version, action_type, change_note, config, actor_id, actor_email
  )
  values (
    v_next_version, v_cur.version, 'publish', v_note, v_snapshot, v_actor_id, coalesce(v_actor_email, '')
  );

  if to_regclass('public.audit_logs') is not null then
    execute 'insert into public.audit_logs(actor_id, action, entity_type, entity_id, details) values ($1, $2, $3, $4, $5)'
    using v_actor_id, 'global_theme.publish', 'global_theme_settings', '1',
      jsonb_build_object('previous_version', v_cur.version, 'new_version', v_next_version, 'note', v_note);
  end if;

  return v_next;
end;
$$;

revoke all on function public.admin_publish_global_theme(integer, jsonb, text) from public, anon;
grant execute on function public.admin_publish_global_theme(integer, jsonb, text) to authenticated;

-- 5. Rollback global theme to a prior verified revision (Admin-only + optimistic lock)
create or replace function public.admin_rollback_global_theme(
  p_expected_version integer,
  p_target_version integer,
  p_change_note text default ''
)
returns public.global_theme_settings
language plpgsql
security definer
set search_path = ''
as $$
declare
  v_actor_id uuid := auth.uid();
  v_actor_email text := '';
  v_cur public.global_theme_settings%rowtype;
  v_target public.global_theme_revisions%rowtype;
  v_next public.global_theme_settings%rowtype;
  v_next_version integer;
  v_note text;
begin
  if not private.is_admin() then
    raise exception 'Administrator access required';
  end if;

  select * into v_cur
  from public.global_theme_settings
  where id = 1
  for update;

  if not found then
    raise exception 'Global theme settings row missing';
  end if;

  if p_expected_version is null or v_cur.version <> p_expected_version then
    raise exception 'Theme version conflict: current version is %, please refresh before rolling back', v_cur.version;
  end if;

  select * into v_target
  from public.global_theme_revisions
  where version = p_target_version;

  if not found then
    raise exception 'Target theme revision v% not found', p_target_version;
  end if;

  select coalesce(u.email, '') into v_actor_email
  from auth.users u
  where u.id = v_actor_id;

  v_next_version := v_cur.version + 1;
  v_note := left(coalesce(nullif(trim(p_change_note), ''), format('Rolled back from v%s to v%s', v_cur.version, p_target_version)), 240);

  update public.global_theme_settings
  set version = v_next_version,
      mode = coalesce(v_target.config->>'mode', 'dark'),
      accent_color = private.validate_hex_color(v_target.config->>'accentColor', 'accentColor'),
      background_color = private.validate_hex_color(v_target.config->>'backgroundColor', 'backgroundColor'),
      surface_color = private.validate_hex_color(v_target.config->>'surfaceColor', 'surfaceColor'),
      card_color = private.validate_hex_color(v_target.config->>'cardColor', 'cardColor'),
      text_primary = private.validate_hex_color(v_target.config->>'textPrimary', 'textPrimary'),
      text_secondary = private.validate_hex_color(v_target.config->>'textSecondary', 'textSecondary'),
      border_color = private.validate_hex_color(v_target.config->>'borderColor', 'borderColor'),
      border_radius = coalesce(v_target.config->>'borderRadius', 'standard'),
      typography_scale = coalesce(v_target.config->>'typographyScale', 'default'),
      layout_density = coalesce(v_target.config->>'layoutDensity', 'comfortable'),
      nav_style = coalesce(v_target.config->>'navStyle', 'sidebar-pill'),
      mobile_nav_style = coalesce(v_target.config->>'mobileNavStyle', 'bottom-bar'),
      portal_tagline = coalesce(v_target.config->>'portalTagline', 'Student to student. On campus.'),
      updated_by = v_actor_id,
      updated_at = now()
  where id = 1
  returning * into v_next;

  insert into public.global_theme_revisions (
    version, previous_version, action_type, restored_from_version, change_note, config, actor_id, actor_email
  )
  values (
    v_next_version, v_cur.version, 'rollback', p_target_version, v_note, v_target.config, v_actor_id, coalesce(v_actor_email, '')
  );

  if to_regclass('public.audit_logs') is not null then
    execute 'insert into public.audit_logs(actor_id, action, entity_type, entity_id, details) values ($1, $2, $3, $4, $5)'
    using v_actor_id, 'global_theme.rollback', 'global_theme_settings', '1',
      jsonb_build_object('previous_version', v_cur.version, 'restored_from', p_target_version, 'new_version', v_next_version, 'note', v_note);
  end if;

  return v_next;
end;
$$;

revoke all on function public.admin_rollback_global_theme(integer, integer, text) from public, anon;
grant execute on function public.admin_rollback_global_theme(integer, integer, text) to authenticated;

-- Add global_theme_settings to Realtime so all open portals sync live without rebuild
do $$
begin
  if exists (select 1 from pg_publication where pubname = 'supabase_realtime')
     and not exists (
       select 1 from pg_publication_tables
       where pubname = 'supabase_realtime'
         and schemaname = 'public'
         and tablename = 'global_theme_settings'
     ) then
    alter publication supabase_realtime add table public.global_theme_settings;
  end if;
end $$;

-- 6. High-concurrency composite indexes (idempotent & safe)
create index if not exists orders_customer_created_desc_idx
  on public.orders(customer_id, created_at desc);

create index if not exists orders_status_created_desc_idx
  on public.orders(status, created_at desc);

create index if not exists order_assignments_writer_assigned_idx
  on public.order_assignments(writer_id, assigned_at desc);

create index if not exists runner_tasks_runner_status_assigned_idx
  on public.runner_tasks(runner_id, status, assigned_at desc);

create index if not exists runner_tasks_order_idx
  on public.runner_tasks(order_id);

create index if not exists writer_quotes_order_status_idx
  on public.writer_quotes(order_id, status);

create index if not exists writer_quotes_writer_status_idx
  on public.writer_quotes(writer_id, status);

create index if not exists order_offers_order_status_idx
  on public.order_offers(order_id, status);

create index if not exists marketplace_notifications_user_unread_created_idx
  on public.marketplace_notifications(user_id, created_at desc)
  where read_at is null;

create index if not exists handover_events_order_stage_idx
  on public.handover_events(order_id, stage);

create index if not exists cancellation_requests_status_requested_idx
  on public.cancellation_requests(status, requested_at desc);

create index if not exists financial_ledger_account_created_idx
  on public.financial_ledger(account_user_id, created_at desc);

create index if not exists application_review_events_app_created_idx
  on public.application_review_events(application_id, created_at desc);

create index if not exists subjects_active_term_name_idx
  on public.subjects(term_id, name)
  where active = true;

create index if not exists terms_active_course_sort_idx
  on public.terms(course_id, sort_order)
  where active = true;
