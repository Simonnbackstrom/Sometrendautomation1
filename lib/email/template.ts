import {
  isTrendPlatform,
  type EmailAttachment,
  type GenerateEmailRequest,
  type GenerateEmailResponse,
  type TrendItem,
} from "./types";
import { CARD_RADIUS, CARD_SIZES, renderTrendCardImage, staticEmailImages, type InlineImage } from "./images";
import { branchLabel } from "../industry";

// Veckomejlet med trender — byggt efter SoMe:s design (logga, rubriken "Dina hetaste trender för veckan",
// en stor utvald trend i stående 9:16 med texten bredvid, två mindre, veckans tips, CTA, sociala ikoner,
// supportruta och sidfot), med innehåll som plattformens trendkort:
// trendens riktiga bild, plattform, kreatör, visningar/likes/engagemang och
// hashtaggar. AI-rubrik och sammanfattning finns på under 3 % av raderna, så
// mejlet bygger på det som faktiskt finns och hittar inte på resten.
//
// Bilder: alla bilder bäddas in i mejlet som inline-bilagor (cid:), se
// images.ts. Därför syns de även i Outlook/Gmail som blockerar externa
// bilder, och inget beror på att en extern server svarar när mejlet öppnas.

const DEFAULT_FROM_NAME = "SoMe";
const DEFAULT_FROM_EMAIL = "trender@app.somesoftware.io";
const SUPPORT_EMAIL = "support@somesoftware.io";

// Trendsidan i SoMe. Team-id:t spelar ingen roll för mottagaren: sidan skickar
// en inloggad användare vidare till sitt eget team (checkAndRedirect i
// app/dashboard/[teamId]/trends/page.tsx). /trends utan dashboard ger 404.
export const TRENDS_URL = process.env.TRENDS_URL || "https://app.somesoftware.io/dashboard/1333/trends";

// Länkar till SoMe:s konton (ikonerna under "Följ oss på sociala medier!").
// Kan skrivas över med miljövariablerna om adresserna ändras.
const SOCIAL_LINKS = {
  linkedin: process.env.SOCIAL_LINKEDIN_URL || "https://www.linkedin.com/company/some-soft-ware/",
  instagram: process.env.SOCIAL_INSTAGRAM_URL || "https://www.instagram.com/somesoftware.io/",
  tiktok: process.env.SOCIAL_TIKTOK_URL || "https://www.tiktok.com/@somesoftware",
};

// Färger och typsnitt från designen.
const TEXT = "#1a1530";
const TEXT_MUTED = "#5b5670";
const PURPLE = "#3b1d8f"; // etiketter, länkar, "Vi på SoMe"
const BUTTON = "#4a1590"; // knapparna
const LAVENDER = "#f3eefc"; // ljuslila rutor
const LAVENDER_BAND = "#ebe4f8"; // supportbandet
const DIVIDER = "#e7e3ef";
const FOOTER_BG = "#f6f5f8";
const HIGHLIGHT = "#fde68a"; // gul markering bakom supportadressen

// Gmail och Outlook laddar inte webbtypsnitt — då används Georgia, som ser
// betydligt bättre ut än Times.
const SERIF = "'Instrument Serif',Georgia,'Times New Roman',serif";
const SANS = "'Inter',-apple-system,BlinkMacSystemFont,'Segoe UI',Roboto,Helvetica,Arial,sans-serif";

function escapeHtml(input: string): string {
  return input
    .replace(/&/g, "&amp;")
    .replace(/</g, "&lt;")
    .replace(/>/g, "&gt;")
    .replace(/"/g, "&quot;")
    .replace(/'/g, "&#39;");
}

// Titlarna är ofta hela captions ("XG - O.R.B (Obviously Reads Bro) Official
// Music Video 🎥"). Kortas vid ett ordbyte så att de ryms på två rader.
function shortTitle(text: string, max: number): string {
  // Emojis tas bort: Outlook och äldre Gmail visar dem som rutor, och i en
  // rubrik hamnar de ofta ensamma på en egen rad.
  const t = text
    .replace(/[\p{Extended_Pictographic}\u{FE0F}\u{200D}]/gu, "")
    .replace(/\s{2,}/g, " ")
    .trim();
  if (t.length <= max) return t;
  const cut = t.slice(0, max);
  const space = cut.lastIndexOf(" ");
  return `${(space > max * 0.5 ? cut.slice(0, space) : cut).replace(/[\s.,;:!?(–-]+$/, "")}…`;
}

function limitWords(text: string, max: number): string {
  const words = text.trim().split(/\s+/).filter(Boolean);
  if (words.length <= max) return words.join(" ");
  return `${words.slice(0, max).join(" ").replace(/[.,;:!?–-]+$/, "")}…`;
}

const compactNumber = new Intl.NumberFormat("sv-SE", { notation: "compact", maximumFractionDigits: 1 });
const percentNumber = new Intl.NumberFormat("sv-SE", { maximumFractionDigits: 1 });

function platformLabel(platform: string): string {
  return platform.toLowerCase() === "tiktok" ? "TikTok" : platform.toLowerCase() === "instagram" ? "Instagram" : platform;
}

interface Stat {
  label: string;
  value: string;
}

// Trendens riktiga siffror — bara de som finns på raden.
function trendStats(trend: TrendItem): Stat[] {
  const stats: Stat[] = [];
  if (typeof trend.growthPercent === "number") {
    stats.push({ label: "Tillväxt", value: `${trend.growthPercent > 0 ? "+" : ""}${trend.growthPercent}\u00a0%` });
  }
  if (typeof trend.views === "number" && trend.views > 0) stats.push({ label: "Visningar", value: compactNumber.format(trend.views) });
  if (typeof trend.likes === "number" && trend.likes > 0) stats.push({ label: "Likes", value: compactNumber.format(trend.likes) });
  // Samma regel som plattformen: 0 eller över 100 % är inte ett mätvärde.
  if (typeof trend.engagement === "number" && trend.engagement > 0 && trend.engagement <= 1) {
    stats.push({ label: "Engagemang", value: `${percentNumber.format(trend.engagement * 100)}\u00a0%` });
  }
  return stats;
}

// Etiketterna som ritas på kortbilden, t.ex. "2,4 mn visningar". På de små
// korten bara siffran ("11,8 %"), som plattformens trendkort — kortet krymps
// på mobilen och en lång etikett blir oläslig.
function imageBadges(trend: TrendItem, short = false): string[] {
  if (short) {
    const stats = trendStats(trend);
    const pick =
      stats.find((st) => st.label === "Engagemang") ??
      stats.find((st) => st.label === "Tillväxt") ??
      stats.find((st) => st.label === "Visningar");
    if (!pick) return [];
    const value = pick.value.replace("\u00a0", " ");
    return [pick.label === "Visningar" ? `${value} visn.` : value];
  }
  const out: string[] = [];
  for (const st of trendStats(trend)) {
    if (st.label === "Visningar") out.push(`${st.value} visningar`);
    if (st.label === "Engagemang") out.push(`${st.value.replace("\u00a0", " ")} engagemang`);
    if (st.label === "Tillväxt") out.push(`${st.value.replace("\u00a0", " ")} senaste veckan`);
  }
  if (out.length === 0) {
    const likes = trendStats(trend).find((st) => st.label === "Likes");
    if (likes) out.push(`${likes.value} likes`);
  }
  // Engagemang först på de små korten, som i plattformen.
  return out.sort((a, b) => Number(b.includes("engagemang")) - Number(a.includes("engagemang")));
}

function hashtagLine(trend: TrendItem, max: number): string {
  return (trend.hashtags ?? []).slice(0, max).map((t) => `#${t}`).join(" ");
}

// ---------------------------------------------------------------------------
// Byggstenar
// ---------------------------------------------------------------------------

function button(label: string, href: string): string {
  return `<table role="presentation" class="btn" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto 0 0;">
  <tr>
    <td align="center" bgcolor="${BUTTON}" style="background-color:${BUTTON};border-radius:999px;">
      <!--[if mso]>
      <v:roundrect xmlns:v="urn:schemas-microsoft-com:vml" xmlns:w="urn:schemas-microsoft-com:office:word" href="${escapeHtml(href)}" style="height:48px;v-text-anchor:middle;width:230px;" arcsize="50%" stroke="f" fillcolor="${BUTTON}">
      <w:anchorlock/><center style="color:#ffffff;font-family:Arial,sans-serif;font-size:15px;font-weight:bold;">${label}</center>
      </v:roundrect>
      <![endif]-->
      <!--[if !mso]><!-->
      <a href="${escapeHtml(href)}" class="btn-a" style="display:inline-block;padding:15px 32px;font-family:${SANS};font-size:15px;font-weight:700;line-height:18px;color:#ffffff;text-decoration:none;border-radius:999px;">${label}</a>
      <!--<![endif]-->
    </td>
  </tr>
</table>`;
}

function centeredButton(label: string, href: string): string {
  return button(label, href).replace("margin:0 auto 0 0;", "margin:0 auto;");
}

function divider(): string {
  return `<tr><td class="px" style="padding:0 36px;"><div style="height:1px;line-height:1px;font-size:1px;background-color:${DIVIDER};">&nbsp;</div></td></tr>`;
}

function cardImage(src: string, href: string, width: number, height: number, alt: string, radius = 16): string {
  return `<a href="${escapeHtml(href)}" style="text-decoration:none;display:block;"><img src="${src}" width="${width}" height="${height}" alt="${escapeHtml(alt)}" class="card-img" style="display:block;width:100%;max-width:${width}px;height:auto;border:0;outline:none;border-radius:${radius}px;" /></a>`;
}

function smallTrend(trend: TrendItem, imageSrc: string, ctaUrl: string): string {
  const { width, height } = CARD_SIZES.small;
  // Kortet leder in i SoMe, inte till TikTok/Instagram: mejlet ska få
  // mottagaren att logga in och se sina trender där.
  const href = ctaUrl;
  const meta = [trend.leadIn, platformLabel(trend.platform)].filter(Boolean).join(" · ");
  const desc = trend.description ? limitWords(trend.description, 25) : "";
  const tags = hashtagLine(trend, 3);
  return `${cardImage(imageSrc, href, width, height, `${trend.title} på ${platformLabel(trend.platform)}`)}
  <div class="sm-meta" style="font-family:${SANS};font-size:12px;font-weight:600;color:${TEXT_MUTED};margin:14px 0 4px;">${escapeHtml(meta)}</div>
  <div class="serif sm-title" style="font-family:${SERIF};font-size:22px;line-height:1.2;color:${TEXT};margin:0 0 8px;">${escapeHtml(shortTitle(trend.title, 44))}</div>
  ${desc ? `<div class="sm-desc" style="font-family:${SANS};font-size:13px;line-height:1.55;color:${TEXT_MUTED};margin:0 0 8px;">${escapeHtml(desc)}</div>` : ""}
  ${tags ? `<div class="sm-tags" style="font-family:${SANS};font-size:12px;line-height:1.5;color:${PURPLE};margin:0 0 10px;">${escapeHtml(tags)}</div>` : ""}
  <a href="${escapeHtml(href)}" class="sm-link" style="font-family:${SANS};font-size:13px;font-weight:700;color:${PURPLE};text-decoration:none;">Se trenden i SoMe &rarr;</a>`;
}

// "Siffrorna bakom trenden": ljuslila ruta med etiketter i versaler ovanför
// värdena. Står i textspalten bredvid den stående bilden.
function statsBox(trend: TrendItem): string {
  const stats = trendStats(trend);
  if (stats.length === 0) return "";
  const cells = stats
    .map(
      (st) => `<td valign="top" align="center" class="stat" width="${Math.floor(100 / stats.length)}%" style="padding:0 2px;text-align:center;">
          <div class="stat-lbl" style="font-family:${SANS};font-size:10px;font-weight:600;letter-spacing:0.3px;white-space:nowrap;text-transform:uppercase;color:${TEXT_MUTED};">${st.label}</div>
          <div class="stat-val" style="font-family:${SANS};font-size:18px;font-weight:700;color:${PURPLE};margin-top:2px;white-space:nowrap;">${escapeHtml(st.value)}</div>
        </td>`
    )
    .join("");
  return `<table role="presentation" class="hero-stats" width="100%" cellpadding="0" cellspacing="0" border="0" style="margin-top:18px;">
      <tr><td class="box-stats" align="center" bgcolor="${LAVENDER}" style="background-color:${LAVENDER};border-radius:12px;padding:12px 8px 14px;text-align:center;">
        <div class="stats-title" style="font-family:${SANS};font-size:12px;font-weight:700;color:${PURPLE};margin-bottom:8px;">Siffrorna bakom trenden</div>
        <table role="presentation" class="stat-table" width="100%" cellpadding="0" cellspacing="0" border="0"><tr>${cells}</tr></table>
      </td></tr>
    </table>`;
}

// Förhandstexten i inkorgen. Kompletterar ämnesraden ("Dina hetaste trender
// för veckan") i stället för att upprepa den.
function previewTextFor(niche: string): string {
  return `Se vad som tar fart inom ${branchLabel(niche)} och logga in i SoMe för att se alla dina trender.`;
}

function renderPlainText(
  data: GenerateEmailRequest,
  trends: TrendItem[],
  ctaUrl: string,
  unsubscribeUrl: string
): string {
  const [featured, ...rest] = trends;
  return [
    // Första raden visas som förhandstext i inkorgen (t.ex. Gmail-appen), så
    // den får inte upprepa ämnesraden och skrivs utan versaler.
    previewTextFor(data.niche),
    "",
    `Din hetaste trend just nu · ${platformLabel(featured.platform)}`,
    featured.title,
    ...(featured.leadIn ? [featured.leadIn] : []),
    ...(featured.description ? [limitWords(featured.description, 40)] : []),
    trendStats(featured).map((st) => `${st.label}: ${st.value}`).join(" · "),
    hashtagLine(featured, 4),
    ...(featured.howToUse ? ["", `Så kan du använda den: ${featured.howToUse}`] : []),
    "",
    `Se trenden i SoMe: ${ctaUrl}`,
    "",
    ...(rest.length > 0
      ? [
          "Fler av dina trender den här veckan",
          ...rest.map(
            (t) =>
              `- ${t.title} (${platformLabel(t.platform)}${t.leadIn ? `, ${t.leadIn}` : ""}): ${trendStats(t)
                .map((st) => `${st.label.toLowerCase()} ${st.value}`)
                .join(", ")}`
          ),
          `Se dem i SoMe: ${ctaUrl}`,
          "",
        ]
      : []),
    "Tips från oss: Häng på medan trenden är het",
    "Med trender räcker det att vara tidig, det behöver inte bli perfekt. Spara ljudet eller formatet direkt, spela in i mobilen och ge det din egen twist. I SoMe ser du vilka trender som passar dig bäst just nu.",
    "",
    `Logga in och se alla dina trender: ${ctaUrl}`,
    "",
    "Lycka till med innehållet den här veckan!",
    "Vi på SoMe",
    "",
    `Frågor, feedback eller vill du bli PRO-användare? Mejla ${SUPPORT_EMAIL}`,
    "",
    `Du får det här mejlet varje vecka med trender inom ${branchLabel(data.niche)} från SoMe.`,
    `Vill du inte längre få våra utskick? Avregistrera dig här: ${unsubscribeUrl}`,
  ].join("\n");
}

// ---------------------------------------------------------------------------
// Mejlet
// ---------------------------------------------------------------------------

export interface RenderOptions {
  /**
   * "cid" (standard): bilderna refereras som cid: och skickas som inline-bilagor
   * — det som används i riktiga utskick.
   * "data-uri": bilderna läggs direkt i HTML:en — bara för förhandsvisning i
   * webbläsaren (GET /api/generate-email). Använd inte i mejl: Gmail visar inte data-URI:er.
   */
  imageMode?: "cid" | "data-uri";
}

export async function renderTrendsEmail(
  data: GenerateEmailRequest,
  options: RenderOptions = {}
): Promise<GenerateEmailResponse> {
  // Bara TikTok och Instagram, och designen har plats för tre trender.
  const trends = data.trends.filter((t) => isTrendPlatform(t.platform)).slice(0, 3);
  if (trends.length < 1) {
    throw new Error("at least one TikTok or Instagram trend is required");
  }

  const [featured, ...rest] = trends;
  const ctaUrl = data.ctaUrl ?? TRENDS_URL;
  const unsubscribeUrl = data.unsubscribeUrl ?? "#";
  const fromName = data.fromName ?? DEFAULT_FROM_NAME;
  const fromEmail = data.fromEmail ?? DEFAULT_FROM_EMAIL;
  const replyTo = data.replyTo ?? fromEmail;
  const nicheLabel = branchLabel(data.niche);
  const subject = "Dina hetaste trender för veckan";
  const previewText = previewTextFor(data.niche);

  // Bilder: statiska + ett kort per trend (byggs parallellt).
  const [statics, ...cards] = await Promise.all([
    staticEmailImages(),
    ...trends.map((t, i) =>
      renderTrendCardImage(
        i === 0
          ? {
              thumbnailUrl: t.thumbnailUrl,
              platform: t.platform,
              rank: 1,
              badges: [],
              creator: t.leadIn,
              likes: typeof t.likes === "number" && t.likes > 0 ? compactNumber.format(t.likes) : undefined,
              views: typeof t.views === "number" && t.views > 0 ? compactNumber.format(t.views) : undefined,
            }
          : { thumbnailUrl: t.thumbnailUrl, platform: t.platform, rank: i + 1, badges: imageBadges(t, true) },
        i === 0 ? "hero" : "small"
      )
    ),
  ]);
  const images: InlineImage[] = [
    ...statics,
    ...cards.map((content, i) => ({
      contentId: `trend-${i + 1}`,
      filename: `trend-${i + 1}.jpg`,
      contentType: "image/jpeg" as const,
      content,
    })),
  ];
  const src = (contentId: string): string => {
    const img = images.find((i) => i.contentId === contentId);
    if (!img) throw new Error(`missing image ${contentId}`);
    return options.imageMode === "data-uri"
      ? `data:${img.contentType};base64,${img.content.toString("base64")}`
      : `cid:${img.contentId}`;
  };

  const hero = CARD_SIZES.hero;
  const featuredHref = ctaUrl;
  const featuredTags = hashtagLine(featured, 4);

  const smallTrendsRow =
    rest.length === 0
      ? ""
      : `
  <tr><td class="px m-center" align="center" style="padding:36px 36px 8px;text-align:center;">
    <div class="serif h2" style="font-family:${SERIF};font-size:32px;line-height:1.15;color:${TEXT};">Fler av dina trender den&nbsp;h&auml;r&nbsp;veckan</div>
  </td></tr>
  <tr><td class="px" style="padding:16px 36px 8px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="table-layout:fixed;">
      <tr>
        <td class="col col-left m-center" width="50%" valign="top" align="center" style="padding-right:8px;text-align:center;">${smallTrend(rest[0], src("trend-2"), ctaUrl)}</td>
        <td class="col col-right m-center" width="50%" valign="top" align="center" style="padding-left:8px;text-align:center;">${rest[1] ? smallTrend(rest[1], src("trend-3"), ctaUrl) : ""}</td>
      </tr>
    </table>
  </td></tr>`;

  const html = `<!DOCTYPE html>
<html lang="sv" xmlns:v="urn:schemas-microsoft-com:vml" xmlns:o="urn:schemas-microsoft-com:office:office">
<head>
<meta charset="UTF-8">
<meta name="viewport" content="width=device-width,initial-scale=1.0">
<meta name="x-apple-disable-message-reformatting">
<meta name="color-scheme" content="light only">
<meta name="supported-color-schemes" content="light only">
<title>Dina trender | SoMe</title>
<link href="https://fonts.googleapis.com/css2?family=Instrument+Serif&amp;family=Inter:wght@400;500;700&amp;display=swap" rel="stylesheet">
<style>
  :root { color-scheme: light only; supported-color-schemes: light only; }
  body { margin:0; padding:0; -webkit-text-size-adjust:100%; }
  a { color:${PURPLE}; }
  /* Mobil: samma layout som på datorn men tätare och med större tryckytor.
     De två små trenderna ligger kvar sida vid sida, som i designen. */
  @media screen and (max-width: 600px) {
    .px { padding-left:18px !important; padding-right:18px !important; }
    .h1 { font-size:34px !important; }
    .h-title { font-size:28px !important; }
    .h2 { font-size:26px !important; }
    .h2-cta { font-size:30px !important; }
    .h3 { font-size:24px !important; }
    .box { padding:18px 18px 20px !important; }
    .col-left { padding-right:6px !important; }
    .col-right { padding-left:6px !important; }
    .sm-meta { font-size:11px !important; margin-top:10px !important; }
    .sm-desc, .sm-tags { font-size:12px !important; }
    .btn-row, .btn { width:100% !important; }
    .stack { display:block !important; width:100% !important; padding:0 !important; }
    /* Den stora trenden: bilden och rubriken sida vid sida, siffrorna och
       knappen i full bredd under, så att inget trängs på smala skärmar */
    .desk-only { display:none !important; }
    .mob-only { display:block !important; max-height:none !important; overflow:visible !important; padding-top:16px !important; }
    .hero-img { width:46% !important; }
    .hero-text { padding-left:14px !important; }
    .hero-label { font-size:10px !important; letter-spacing:0.8px !important; }
    .hero-title { font-size:20px !important; line-height:1.18 !important; margin:6px 0 6px !important; }
    .hero-meta { font-size:12px !important; margin-bottom:6px !important; }
    .hero-desc { display:none !important; }
    .hero-tags { font-size:12px !important; margin-top:4px !important; }
    .stack-center { text-align:center !important; padding-top:16px !important; }
    .btn-a { display:block !important; text-align:center !important; }
    /* Allt centrerat på mobilen */
    .m-center, .m-center div { text-align:center !important; }
    .card-img { margin:0 auto !important; }
    /* Små kort: luftigare och utan hashtaggar (för trångt i en smal spalt) */
    .sm-tags { display:none !important; }
    .sm-title { font-size:17px !important; line-height:1.22 !important; margin-bottom:6px !important; }
    .sm-desc { margin-bottom:10px !important; }
  }
</style>
<!--[if mso]><style>.serif{font-family:Georgia,serif !important;}</style><![endif]-->
</head>
<body style="margin:0;padding:0;background-color:#ffffff;-webkit-text-size-adjust:100%;-ms-text-size-adjust:100%;text-size-adjust:100%;">
<div style="display:none;max-height:0;overflow:hidden;mso-hide:all;">${escapeHtml(previewText)}&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;&#847;&zwnj;&nbsp;</div>
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="background-color:#ffffff;">
<tr><td align="center">
<!--[if mso]><table role="presentation" width="600" cellpadding="0" cellspacing="0" border="0"><tr><td><![endif]-->
<table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0" style="max-width:600px;width:100%;background-color:#ffffff;-webkit-text-size-adjust:100%;text-size-adjust:100%;">

  <!-- Logga -->
  <tr><td align="center" style="padding:36px 20px 8px;">
    <img src="${src("some-logo")}" width="96" height="47" alt="SoMe" style="display:block;width:96px;height:auto;border:0;" />
  </td></tr>

  <!-- Hälsning -->
  <tr><td class="px" align="center" style="padding:24px 36px 0;">
    <div class="h1 serif" style="font-family:${SERIF};font-size:44px;line-height:1.1;color:${TEXT};">Dina hetaste trender f&ouml;r&nbsp;veckan</div>
    <div style="font-family:${SANS};font-size:15px;line-height:1.65;color:${TEXT_MUTED};margin-top:18px;">H&auml;r &auml;r de hetaste trenderna i din bransch, <strong style="color:${PURPLE};">${escapeHtml(nicheLabel)}</strong>, just nu. Logga in i SoMe f&ouml;r att se alla dina trender.</div>
  </td></tr>

  <!-- Din hetaste trend: stående bild som i appen, texten till höger -->
  <tr><td class="px" style="padding:36px 36px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr>
        <td class="hero-img" width="${hero.width}" valign="middle" style="width:${hero.width}px;">
          ${cardImage(src("trend-1"), featuredHref, hero.width, hero.height, `${featured.title} på ${platformLabel(featured.platform)}`, CARD_RADIUS.hero)}
        </td>
        <td class="hero-text" valign="middle" style="text-align:left;padding-left:24px;-webkit-text-size-adjust:100%;text-size-adjust:100%;">
          <div class="hero-label" style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${PURPLE};">Din hetaste trend just nu</div>
          <div class="serif hero-title" style="font-family:${SERIF};font-size:28px;line-height:1.15;color:${TEXT};margin:10px 0 8px;">${escapeHtml(shortTitle(featured.title, 60))}</div>
          <div class="hero-meta" style="font-family:${SANS};font-size:13px;font-weight:600;color:${TEXT_MUTED};margin-bottom:12px;">${escapeHtml([featured.leadIn, platformLabel(featured.platform)].filter(Boolean).join(" · "))}</div>
          ${featured.description ? `<div class="hero-desc" style="font-family:${SANS};font-size:14px;line-height:1.6;color:${TEXT_MUTED};">${escapeHtml(limitWords(featured.description, 32))}</div>` : ""}
          ${featuredTags ? `<div class="hero-tags" style="font-family:${SANS};font-size:13px;line-height:1.5;color:${PURPLE};margin-top:10px;">${escapeHtml(featuredTags)}</div>` : ""}
          <div class="desk-only">
            ${statsBox(featured)}
            <div class="hero-btn" style="margin-top:20px;">${button("Se trenden i SoMe", ctaUrl)}</div>
          </div>
        </td>
      </tr>
      <!-- Mobil: siffrorna och knappen i full bredd under bilden, så att de får plats på alla skärmar -->
      <tr><td colspan="2" style="padding:0;">
        <div class="mob-only" style="display:none;max-height:0;overflow:hidden;mso-hide:all;">
          ${statsBox(featured)}
          <div style="margin-top:14px;">${centeredButton("Se trenden i SoMe", ctaUrl)}</div>
        </div>
      </td></tr>
    </table>
  </td></tr>
  ${
    featured.howToUse
      ? `<tr><td class="px" style="padding:12px 36px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="box m-center" bgcolor="${LAVENDER}" style="background-color:${LAVENDER};border-radius:12px;padding:16px 18px;">
        <div style="font-family:${SANS};font-size:13px;font-weight:700;color:${PURPLE};margin-bottom:6px;">S&aring; kan du anv&auml;nda den</div>
        <div style="font-family:${SANS};font-size:14px;line-height:1.55;color:${TEXT};">${escapeHtml(featured.howToUse)}</div>
      </td></tr>
    </table>
  </td></tr>`
      : ""
  }
  <tr><td style="padding:0 0 36px;font-size:0;line-height:0;">&nbsp;</td></tr>

  ${divider()}

  <!-- Fler trender -->
  ${smallTrendsRow}

  <!-- Veckans tips -->
  <tr><td class="px" style="padding:20px 36px 0;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="box m-center" bgcolor="${LAVENDER}" style="background-color:${LAVENDER};border:1px solid #e4dafa;border-radius:16px;padding:26px 26px 28px;">
        <div style="font-family:${SANS};font-size:11px;font-weight:700;letter-spacing:1.4px;text-transform:uppercase;color:${PURPLE};">Tips fr&aring;n oss</div>
        <div class="serif h3" style="font-family:${SERIF};font-size:28px;line-height:1.15;color:${TEXT};margin:10px 0 10px;">H&auml;ng p&aring; medan trenden &auml;r het</div>
        <div style="font-family:${SANS};font-size:14px;line-height:1.6;color:${TEXT};">Med trender r&auml;cker det att vara tidig, det beh&ouml;ver inte bli perfekt. Spara ljudet eller formatet direkt, spela in i mobilen och ge det din egen twist. I SoMe ser du vilka trender som passar dig b&auml;st just nu.</div>
      </td></tr>
    </table>
  </td></tr>

  <!-- Se vad som trendar -->
  <tr><td class="px" align="center" style="padding:48px 36px 0;">
    <div class="serif h2-cta" style="font-family:${SERIF};font-size:38px;line-height:1.15;color:${TEXT};">Se alla dina trender i&nbsp;SoMe</div>
    <div style="font-family:${SANS};font-size:15px;line-height:1.65;color:${TEXT_MUTED};margin:14px 0 24px;">Logga in f&ouml;r att se alla trender inom ${escapeHtml(nicheLabel)}, uppdaterade l&ouml;pande, och hitta inspiration till ditt n&auml;sta inl&auml;gg.</div>
    ${centeredButton("Logga in och se dina trender", ctaUrl)}
  </td></tr>
  <tr><td class="px" align="center" style="padding:32px 36px 36px;">
    <div style="font-family:${SANS};font-size:14px;color:${TEXT_MUTED};">Lycka till med inneh&aring;llet den h&auml;r veckan!</div>
    <div class="serif" style="font-family:${SERIF};font-size:24px;color:${PURPLE};margin-top:4px;">Vi p&aring; SoMe</div>
  </td></tr>

  ${divider()}

  <!-- Sociala medier -->
  <tr><td align="center" style="padding:28px 20px 32px;">
    <div class="serif" style="font-family:${SERIF};font-size:20px;color:${TEXT};margin-bottom:14px;">F&ouml;lj oss p&aring; sociala medier!</div>
    <table role="presentation" cellpadding="0" cellspacing="0" border="0" style="margin:0 auto;"><tr>
      <td style="padding:0 5px;"><a href="${escapeHtml(SOCIAL_LINKS.linkedin)}"><img src="${src("icon-linkedin")}" width="28" height="28" alt="LinkedIn" style="display:block;border:0;width:28px;height:28px;" /></a></td>
      <td style="padding:0 5px;"><a href="${escapeHtml(SOCIAL_LINKS.instagram)}"><img src="${src("icon-instagram")}" width="28" height="28" alt="Instagram" style="display:block;border:0;width:28px;height:28px;" /></a></td>
      <td style="padding:0 5px;"><a href="${escapeHtml(SOCIAL_LINKS.tiktok)}"><img src="${src("icon-tiktok")}" width="28" height="28" alt="TikTok" style="display:block;border:0;width:28px;height:28px;" /></a></td>
    </tr></table>
  </td></tr>

  <!-- Support -->
  <tr><td bgcolor="${LAVENDER_BAND}" style="background-color:${LAVENDER_BAND};padding:24px 16px;">
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0" border="0">
      <tr><td class="box" bgcolor="#ffffff" align="center" style="background-color:#ffffff;padding:26px 24px 28px;">
        <img src="${src("icon-heart")}" width="56" height="44" alt="" style="display:block;margin:0 auto 12px;border:0;width:56px;height:44px;" />
        <div style="font-family:${SANS};font-size:14px;line-height:1.7;color:${TEXT};">Du &auml;r varmt v&auml;lkommen att mejla <a href="mailto:${SUPPORT_EMAIL}" style="background-color:${HIGHLIGHT};color:${TEXT};font-weight:700;text-decoration:none;padding:2px 8px;border-radius:999px;">${SUPPORT_EMAIL}</a> om du har fr&aring;gor, feedback eller vill boka ett m&ouml;te f&ouml;r att bli PRO-anv&auml;ndare!</div>
      </td></tr>
    </table>
  </td></tr>

  <!-- Sidfot -->
  <tr><td bgcolor="${FOOTER_BG}" align="center" style="background-color:${FOOTER_BG};padding:30px 20px 34px;">
    <img src="${src("some-logo")}" width="80" height="39" alt="SoMe" style="display:block;margin:0 auto 18px;width:80px;height:auto;border:0;" />
    <div style="font-family:${SANS};font-size:12px;color:${TEXT_MUTED};">Du f&aring;r det h&auml;r mejlet varje vecka med trender inom ${escapeHtml(nicheLabel)} fr&aring;n SoMe.<br>Vill du inte l&auml;ngre f&aring; v&aring;ra utskick? <a href="${escapeHtml(unsubscribeUrl)}" style="color:${TEXT_MUTED};text-decoration:underline;">Avregistrera dig h&auml;r</a>.</div>
  </td></tr>

</table>
<!--[if mso]></td></tr></table><![endif]-->
</td></tr>
</table>
</body>
</html>`;

  const attachments: EmailAttachment[] =
    options.imageMode === "data-uri"
      ? []
      : images.map((i) => ({
          contentId: i.contentId,
          filename: i.filename,
          contentType: i.contentType,
          contentBase64: i.content.toString("base64"),
        }));

  return {
    subject,
    previewText,
    html,
    text: renderPlainText(data, trends, ctaUrl, unsubscribeUrl),
    fromName,
    fromEmail,
    replyTo,
    attachments,
  };
}
