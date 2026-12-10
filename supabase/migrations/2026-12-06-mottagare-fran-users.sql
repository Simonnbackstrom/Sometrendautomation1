-- Engångsmigrering: från den äldre versionen av trendmejlet (egen tabell med
-- e-post + handskriven nisch) till mottagare direkt från SoMe:s users och
-- deras valda bransch. De gamla tabellerna innehöll bara testdata
-- (testutskicket 2026-12-06), så de tas bort och skapas om.
--
-- Kör den här filen EN gång, och sedan supabase/schema.sql.
-- Kör den INTE igen efter att riktiga utskick har gjorts: den tömmer
-- avregistreringar och utskickslogg.

drop view if exists trend_digest_recipients;
drop view if exists trend_digest_user_industry;
drop table if exists trend_digest_log;
drop table if exists trend_digest_subscribers;
