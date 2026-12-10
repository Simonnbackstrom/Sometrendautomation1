-- Kör detta i SQL-editorn i SoMe:s Supabase-projekt (samma databas som
-- next_web_app använder). Filen går att köra flera gånger.
--
-- Trendmejlet skapar inga egna trend- eller användartabeller. Det läser:
--   public.trends         trenderna (platform, type, branch, caption,
--                         source_url, thumbnail_url, trending_score,
--                         created_at, metadata)
--   public.users          vilka som vill ha mejl (email_subscriber = true)
--   public.brand_members  + public.brands: den bransch användaren har valt
--                         (brands.industry) — samma källa som plattformens
--                         trendsida och trendchatt använder.
--
-- Uppgraderar du från den äldre versionen (egen e-post/nisch-tabell): kör
-- först supabase/migrations/2026-12-06-mottagare-fran-users.sql.

-- Avregistrering från trendmejlet, per SoMe-användare. En rad skapas
-- automatiskt första gången användaren får mejlet (för avregistreringslänken).
create table if not exists trend_digest_subscribers (
  user_id uuid primary key references public.users(id) on delete cascade,
  unsubscribed boolean not null default false,
  unsubscribe_token uuid not null unique default gen_random_uuid(),
  created_at timestamptz not null default now(),
  unsubscribed_at timestamptz
);

create table if not exists trend_digest_log (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null references public.users(id) on delete cascade,
  week_number int not null,
  year int not null,
  -- Trendbranschen mejlet byggdes för, så att man i efterhand kan se vilken
  -- bransch varje användare fick trender från.
  branch text,
  status text not null check (status in ('sent', 'failed')),
  error text,
  sent_at timestamptz not null default now()
);

-- En användare kan bara ha ETT lyckat utskick per vecka — skyddet mot att
-- mejlet går ut två gånger av misstag. Misslyckade försök begränsas inte.
create unique index if not exists trend_digest_log_sent_once
  on trend_digest_log (user_id, week_number, year)
  where status = 'sent';

-- Varje SoMe-användares valda bransch.
--
-- Bransch: brands.industry för det varumärke användaren tillhör via
-- brand_members (ägarroll först, sedan senast uppdaterat varumärke med en
-- bransch). Saknas det: varumärket användaren själv har skapat (created_by),
-- samma reserv som plattformens användarinställningar. Ingen bransch alls →
-- industry är null, och användaren får inget trendmejl.
create or replace view trend_digest_user_industry as
with brand_pick as (
  select distinct on (bm.user_id) bm.user_id, b.industry
  from public.brand_members bm
  join public.brands b on b.id = bm.brand_id
  where nullif(trim(b.industry), '') is not null
  order by bm.user_id, (bm.role = 'owner') desc, b.updated_at desc nulls last, b.created_at desc nulls last
),
created_pick as (
  select distinct on (b.created_by) b.created_by as user_id, b.industry
  from public.brands b
  where b.created_by is not null and nullif(trim(b.industry), '') is not null
  order by b.created_by, b.updated_at desc nulls last, b.created_at desc nulls last
)
select
  u.id as user_id,
  lower(trim(u.email)) as email,
  nullif(trim(u.first_name), '') as first_name,
  coalesce(bp.industry, cp.industry) as industry,
  coalesce(u.email_subscriber, false) as email_subscriber
from public.users u
left join brand_pick bp on bp.user_id = u.id
left join created_pick cp on cp.user_id = u.id
where nullif(trim(u.email), '') is not null;

-- Mottagarna: användare med email_subscriber = true som inte har
-- avregistrerat sig från trendmejlet, med sin valda bransch.
create or replace view trend_digest_recipients as
select ui.user_id, ui.email, ui.first_name, ui.industry, s.unsubscribe_token
from trend_digest_user_industry ui
left join trend_digest_subscribers s on s.user_id = ui.user_id
where ui.email_subscriber
  and coalesce(s.unsubscribed, false) = false;

-- Bara servern (service role) ska kunna läsa mottagare och avregistreringar.
alter table trend_digest_subscribers enable row level security;
alter table trend_digest_log enable row level security;
revoke all on trend_digest_user_industry from anon, authenticated;
revoke all on trend_digest_recipients from anon, authenticated;
