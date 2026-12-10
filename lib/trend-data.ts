import { getSupabaseAdmin } from "./supabase";
import { TREND_PLATFORMS, type TrendItem, type TrendPlatform } from "./email/types";
import { industryToBranch, trendBranches } from "./industry";

// Läser RIKTIGA trender ur SoMe-plattformens egen `trends`-tabell — samma
// tabell och samma urvalsregler som plattformens trendchatt använder
// (SoMe: next_web_app/src/lib/trends/getTopTrends.ts). Vi skapar ingen egen
// trendtabell: allt som visas i mejlet är rader som insamlaren har skrivit.

export interface Subscriber {
  /** SoMe-användarens id (users.id). */
  id: string;
  email: string;
  name: string;
  /**
   * Trendbranschen mejlet ska visa, översatt från användarens valda bransch
   * (brands.industry) på samma sätt som plattformens trendsida. null = ingen
   * bransch vald → användaren får inget trendmejl.
   */
  niche: string | null;
  /** Det värde användaren har sparat i SoMe (för felsökning). */
  industryRaw: string | null;
  unsubscribeToken: string;
}

type RecipientRow = {
  user_id: string;
  email: string;
  first_name: string | null;
  industry: string | null;
  unsubscribe_token: string | null;
};

const RECIPIENT_COLUMNS = "user_id, email, first_name, industry, unsubscribe_token";

/**
 * Mottagarna är SoMe-användarna själva (vyn trend_digest_recipients i
 * supabase/schema.sql): användare med email_subscriber = true som inte har
 * avregistrerat sig från trendmejlet, med den bransch de har valt i SoMe.
 */
export async function getActiveSubscribers(): Promise<Subscriber[]> {
  const supabase = getSupabaseAdmin();
  const load = async (): Promise<RecipientRow[]> => {
    const { data, error } = await supabase.from("trend_digest_recipients").select(RECIPIENT_COLUMNS);
    if (error) throw new Error(`failed to load recipients: ${error.message}`);
    return (data ?? []) as RecipientRow[];
  };

  let rows = await load();

  // Varje mottagare behöver en egen avregistreringstoken. Användare som inte
  // har fått mejlet förut har ingen rad än — skapa dem och läs om.
  const missing = rows.filter((r) => !r.unsubscribe_token).map((r) => ({ user_id: r.user_id }));
  if (missing.length > 0) {
    const { error } = await supabase
      .from("trend_digest_subscribers")
      .upsert(missing, { onConflict: "user_id", ignoreDuplicates: true });
    if (error) throw new Error(`failed to create unsubscribe tokens: ${error.message}`);
    rows = await load();
  }

  return rows
    .filter((r) => r.unsubscribe_token)
    .map((r) => ({
      id: r.user_id,
      email: r.email,
      name: r.first_name?.trim() || "",
      niche: industryToBranch(r.industry),
      industryRaw: r.industry,
      unsubscribeToken: r.unsubscribe_token as string,
    }));
}

/**
 * Den bransch en SoMe-användare har valt, oavsett om hon/han prenumererar.
 * Används BARA för testutskick till en egen adress — vanliga utskick går
 * enbart till trend_digest_recipients.
 */
export async function getUserIndustryByEmail(
  email: string
): Promise<{ name: string; industryRaw: string | null; niche: string | null } | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("trend_digest_user_industry")
    .select("first_name, industry")
    .eq("email", email.trim().toLowerCase())
    .limit(1);
  if (error) throw new Error(`failed to load user industry: ${error.message}`);
  const row = data?.[0] as { first_name: string | null; industry: string | null } | undefined;
  if (!row) return null;
  return { name: row.first_name?.trim() || "", industryRaw: row.industry, niche: industryToBranch(row.industry) };
}

// ---------------------------------------------------------------------------
// Urvalsregler (kopierade från SoMe så att mejlet visar samma sak som appen)
// ---------------------------------------------------------------------------

// Bara rader vars bild fortfarande går att hämta. Äldre rader pekar på en
// borttagen Bunny-zon eller utgångna Apify/Instagram-länkar och ger tomma kort.
// Byter insamlaren zon: uppdatera här OCH i SoMe:s getTopTrends.ts.
const FUNGERANDE_BILDPREFIX = "https://somesoftwareinstatrends.b-cdn.net/%";

// "Aktuell" = insamlad inom 45 dagar från plattformens NYASTE rad (inte från
// idag — insamlingen kan ha stått still). Finns färre än MIN_AKTUELLA sådana
// fylls det på med äldre rader så att mejlet aldrig blir tomt.
const AKTUELL_DAGAR = 45;
const MIN_AKTUELLA = 3;

// Hur många trender mejlet visar: 1 utvald + 2 mindre (designen).
const TRENDS_PER_EMAIL = 3;
const ROWS_PER_PLATFORM = 15;

// ---------------------------------------------------------------------------
// Rad → TrendItem
// ---------------------------------------------------------------------------

type TrendRow = {
  id: string;
  platform: string;
  caption: string | null;
  branch: string | null;
  trending_score: number | null;
  source_url: string | null;
  thumbnail_url: string | null;
  created_at: string | null;
  metadata: unknown;
};

const TREND_COLUMNS =
  "id, platform, caption, branch, trending_score, source_url, thumbnail_url, created_at, metadata";

// title + summary ligger i metadata.analysis, ibland som en JSON-STRÄNG.
// Saknas på de flesta rader — då byggs rubriken av captionen.
function parseAnalysis(metadata: Record<string, unknown>): { title?: string; summary?: string } {
  try {
    const a = metadata.analysis;
    if (!a) return {};
    const obj = (typeof a === "string" ? JSON.parse(a) : a) as Record<string, unknown>;
    return {
      title: typeof obj?.title === "string" ? obj.title : undefined,
      summary: typeof obj?.summary === "string" ? obj.summary : undefined,
    };
  } catch {
    return {};
  }
}

function parseNumber(v: unknown): number | null {
  const n = typeof v === "string" ? Number(v) : v;
  return typeof n === "number" && Number.isFinite(n) ? n : null;
}

// Första ändliga talet bland plattformarnas olika nycklar. Instagram anger -1
// när antalet är dolt — det är "okänt", inte ett värde, och blir null.
function firstCount(metadata: Record<string, unknown>, keys: readonly string[]): number | null {
  for (const k of keys) {
    const n = parseNumber(metadata[k]);
    if (n !== null) return n >= 0 ? n : null;
  }
  return null;
}

function parseCreator(metadata: Record<string, unknown>): string | null {
  const author = metadata.authorMeta as { name?: unknown } | undefined;
  if (author && typeof author.name === "string" && author.name.trim()) return author.name.trim();
  const owner = metadata.ownerUsername;
  if (typeof owner === "string" && owner.trim()) return owner.trim().replace(/^@/, "");
  return null;
}

// Tar bort länkar, hashtags, mentions och kontrolltecken ur en caption.
export function cleanCaption(raw: string): string {
  return raw
    .replace(/https?:\/\/\S+/g, " ")
    .replace(/[#@][\p{L}\p{N}_.]+/gu, " ")
    .replace(/[\u0000-\u001F\u007F]/g, " ")
    .replace(/\s+/g, " ")
    .trim();
}

function truncate(text: string, max: number): string {
  if (text.length <= max) return text;
  const cut = text.slice(0, max - 1);
  const lastSpace = cut.lastIndexOf(" ");
  return `${(lastSpace > max * 0.6 ? cut.slice(0, lastSpace) : cut).trimEnd()}…`;
}

function hasEnoughLetters(text: string): boolean {
  return text.replace(/[^\p{L}]/gu, "").length >= 8;
}

// Delar en (rensad) caption i en rubrik (första meningen) och en fortsättning.
function splitCaption(caption: string): { head: string; rest: string } {
  const cleaned = cleanCaption(caption);
  const match = cleaned.match(/^(.+?[.!?…])\s+(.*)$/u);
  return match ? { head: match[1], rest: match[2] } : { head: cleaned, rest: "" };
}

function hashtagsOf(metadata: Record<string, unknown>): string[] {
  const raw = metadata.hashtags;
  if (!Array.isArray(raw)) return [];
  const out: string[] = [];
  for (const h of raw) {
    const name = typeof h === "string" ? h : (h as { name?: unknown })?.name;
    if (typeof name === "string" && name.replace(/^#/, "").length > 1) out.push(name.replace(/^#/, ""));
  }
  return out;
}

const PLATFORM_LABEL: Record<TrendPlatform, string> = { tiktok: "TikTok", instagram: "Instagram" };

export function rowToTrendItem(row: TrendRow): TrendItem {
  const platform = row.platform.toLowerCase() as TrendPlatform;
  const metadata = (row.metadata && typeof row.metadata === "object" ? row.metadata : {}) as Record<
    string,
    unknown
  >;
  const analysis = parseAnalysis(metadata);
  const creator = parseCreator(metadata);
  const { head, rest } = splitCaption(row.caption ?? "");
  const hashtags = hashtagsOf(metadata).slice(0, 4);

  const title =
    analysis.title && hasEnoughLetters(analysis.title)
      ? truncate(analysis.title, 70)
      : hasEnoughLetters(head)
        ? truncate(head, 70)
        : creator
          ? `Trendar på ${PLATFORM_LABEL[platform]} från @${creator}`
          : `Trendar på ${PLATFORM_LABEL[platform]}`;

  // Bara riktig text — summary finns sällan och captionen är ofta bara
  // hashtaggar. Hellre ingen beskrivning än en påhittad.
  const description =
    analysis.summary && hasEnoughLetters(analysis.summary)
      ? truncate(analysis.summary, 180)
      : hasEnoughLetters(rest)
        ? truncate(rest, 180)
        : "";

  return {
    platform,
    title,
    leadIn: creator ? `@${creator}` : undefined,
    description,
    hashtags,
    url: row.source_url ?? undefined,
    thumbnailUrl: row.thumbnail_url ?? undefined,
    views: firstCount(metadata, ["playCount", "videoPlayCount", "videoViewCount"]),
    likes: firstCount(metadata, ["diggCount", "likesCount"]),
    engagement: parseNumber(metadata.engagementRate),
  };
}

// ---------------------------------------------------------------------------
// Hämtning
// ---------------------------------------------------------------------------

async function newestCollectedAt(platform: TrendPlatform): Promise<Date | null> {
  const supabase = getSupabaseAdmin();
  const { data, error } = await supabase
    .from("trends")
    .select("created_at")
    .eq("platform", platform)
    .eq("type", "video")
    .like("thumbnail_url", FUNGERANDE_BILDPREFIX)
    .order("created_at", { ascending: false })
    .limit(1);
  if (error) throw new Error(`failed to read newest ${platform} trend: ${error.message}`);
  const v = data?.[0]?.created_at;
  return typeof v === "string" ? new Date(v.endsWith("Z") ? v : `${v}Z`) : null;
}

async function fetchRows(
  platform: TrendPlatform,
  branches: string[],
  since: Date | null
): Promise<TrendRow[]> {
  const supabase = getSupabaseAdmin();
  let query = supabase
    .from("trends")
    .select(TREND_COLUMNS)
    .eq("platform", platform)
    .eq("type", "video")
    .like("thumbnail_url", FUNGERANDE_BILDPREFIX)
    .in("branch", branches);
  if (since) {
    // created_at är "timestamp without time zone" — jämför utan Z.
    query = query.gte("created_at", since.toISOString().slice(0, 19));
  }
  const { data, error } = await query
    .order("trending_score", { ascending: false, nullsFirst: false })
    .limit(ROWS_PER_PLATFORM);
  if (error) throw new Error(`failed to load ${platform} trends: ${error.message}`);
  return (data ?? []) as TrendRow[];
}

async function trendsForPlatform(
  platform: TrendPlatform,
  niche: string,
  newest: Date | null
): Promise<TrendItem[]> {
  const branches = trendBranches(niche, platform);
  if (branches.length === 0) return [];
  const since = newest ? new Date(newest.getTime() - AKTUELL_DAGAR * 86_400_000) : null;
  let rows = await fetchRows(platform, branches, since);
  if (rows.length < MIN_AKTUELLA && since) {
    rows = await fetchRows(platform, branches, null);
  }
  return rows.map(rowToTrendItem);
}

// Varvar plattformarna (TikTok, Instagram, TikTok …) så mejlet får en
// blandning, i stället för att jämföra trending_score mellan plattformar —
// poängen räknas av olika insamlare och är inte jämförbara rakt av.
// Dubbletter (samma video) tas bort.
export function interleaveTrends(lists: TrendItem[][], limit = TRENDS_PER_EMAIL): TrendItem[] {
  const out: TrendItem[] = [];
  const seen = new Set<string>();
  const queues = lists.filter((l) => l.length > 0).map((l) => [...l]);
  while (out.length < limit && queues.some((q) => q.length > 0)) {
    for (const q of queues) {
      const next = q.shift();
      if (!next) continue;
      const key = next.url ?? next.thumbnailUrl ?? next.title;
      if (seen.has(key)) continue;
      seen.add(key);
      out.push(next);
      if (out.length >= limit) break;
    }
  }
  return out;
}

/** Trender per nisch, bara TikTok + Instagram, max 3 per nisch. */
export async function getTrendsForNiches(niches: string[]): Promise<Map<string, TrendItem[]>> {
  const newest = new Map<TrendPlatform, Date | null>();
  await Promise.all(
    TREND_PLATFORMS.map(async (p) => newest.set(p, await newestCollectedAt(p)))
  );

  const result = new Map<string, TrendItem[]>();
  for (const niche of Array.from(new Set(niches))) {
    const perPlatform = await Promise.all(
      TREND_PLATFORMS.map((p) => trendsForPlatform(p, niche, newest.get(p) ?? null))
    );
    result.set(niche, interleaveTrends(perPlatform));
  }
  return result;
}
