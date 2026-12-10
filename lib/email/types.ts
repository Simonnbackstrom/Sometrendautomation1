/**
 * Plattformarna vi har fungerande trenddata för i SoMe. Samma två som
 * plattformens egen trendchatt (SoMe: lib/agent/trendPlattform.ts, TRENDVAL).
 * YouTube är medvetet borttaget: dess bilder pekar på en CDN-zon som inte
 * längre svarar.
 */
export const TREND_PLATFORMS = ["tiktok", "instagram"] as const;
export type TrendPlatform = (typeof TREND_PLATFORMS)[number];

export function isTrendPlatform(value: string): value is TrendPlatform {
  return (TREND_PLATFORMS as readonly string[]).includes(value.toLowerCase());
}

export interface TrendItem {
  platform: TrendPlatform;
  title: string;
  /** Kort kursiv rad ovanför beskrivningen, bara på den utvalda trenden (t.ex. "@kreatör"). */
  leadIn?: string;
  description: string;
  /** Länk till själva videon/inlägget. Korten länkar hit när den finns. */
  url?: string;
  /**
   * "Så kan du använda den" — en konkret idé för företag. Finns inte i
   * SoMe:s trenddata i dag; saknas den används en fast text per plattform.
   */
  howToUse?: string;
  /** Hashtaggar från trendraden, utan '#'. */
  hashtags?: string[];
  /** Riktig bild ur SoMe:s trends-tabell. Bäddas in i mejlet (cid:). */
  thumbnailUrl?: string;
  /** Antal visningar (TikTok playCount, Instagram videoPlayCount/videoViewCount). */
  views?: number | null;
  /** Antal likes. */
  likes?: number | null;
  /** Engagemangsgrad 0–1 (metadata.engagementRate). */
  engagement?: number | null;
  /**
   * Tillväxt i procent. Finns INTE i SoMe:s trenddata i dag — fältet visas
   * bara om något faktiskt skickar in det (t.ex. via /api/generate-email).
   * Hitta aldrig på ett värde här.
   */
  growthPercent?: number;
  /** Datapunkter, äldst först (minst 2). Samma sak: visas bara om de finns. */
  sparkline?: number[];
}

export interface GenerateEmailRequest {
  recipientName: string;
  niche: string;
  weekNumber: number;
  /** Första trenden blir "veckans största trend", resten listas under. */
  trends: TrendItem[];
  ctaUrl?: string;
  unsubscribeUrl?: string;
  /** Standard är SoMe:s trendavsändare. */
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
}

/** En inbäddad bild (inline-bilaga). HTML:en pekar på den med src="cid:<contentId>". */
export interface EmailAttachment {
  contentId: string;
  filename: string;
  contentType: string;
  /** Bildens bytes, base64-kodade. */
  contentBase64: string;
}

export interface GenerateEmailResponse {
  subject: string;
  previewText: string;
  html: string;
  text: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  /**
   * Bilderna som HTML:en refererar till. MÅSTE skickas med som inline-bilagor
   * (med samma contentId), annars syns inga bilder i mejlet.
   */
  attachments: EmailAttachment[];
}
