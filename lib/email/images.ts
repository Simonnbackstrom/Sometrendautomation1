import sharp from "sharp";
import { INSTAGRAM_ICON_PATH, TIKTOK_ICON_PATH, textPaths, textWidth } from "./glyphs";
import { LOGO_PNG_BASE64 } from "./logo";

// Alla bilder i mejlet byggs här på servern och bäddas in i själva mejlet
// (inline-bilagor med Content-ID, "cid:"). Därför syns de alltid:
//  - inga externa adresser som mejlprogrammet måste hämta (Outlook och många
//    företagsmejl blockerar externa bilder tills man klickar "visa bilder")
//  - inga CSS-bakgrundsbilder (Gmail tar bort dem i många lägen)
//  - ingen extern bildtjänst som kan ligga nere eller blockeras
// Trendbilderna hämtas dessutom på samma sätt som plattformens bildproxy
// (webbläsar-User-Agent, Referer), annars kan CDN:et svara 403.

export interface InlineImage {
  /** Content-ID, refereras i HTML som src="cid:<contentId>". */
  contentId: string;
  filename: string;
  contentType: "image/png" | "image/jpeg";
  content: Buffer;
}

// ---------------------------------------------------------------------------
// Trendkort: trendens riktiga bild med etiketter, som i plattformen
// ---------------------------------------------------------------------------

// Samma värdar och samma sätt att hämta som plattformens bildproxy
// (SoMe: lib/images/tillatenBildUrl.ts + app/api/image-proxy). CDN:erna svarar
// inte alltid på en "naken" serverförfrågan — en webbläsar-User-Agent och rätt
// Referer behövs, annars blir svaret 403 och kortet blir tomt.
const ALLOWED_IMAGE_HOST_SUFFIXES = [
  "b-cdn.net",
  "cdninstagram.com",
  "fbcdn.net",
  "tiktokcdn.com",
  "tiktokcdn-eu.com",
  "tiktokcdn-us.com",
  "cloudfront.net", // exempeldatan
] as const;

const USER_AGENT =
  "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/120.0.0.0 Safari/537.36";
const ACCEPT = "image/avif,image/webp,image/apng,image/*,*/*;q=0.8";
const FETCH_TIMEOUT_MS = 8000;
const MAX_IMAGE_BYTES = 8 * 1024 * 1024;
const MAX_REDIRECTS = 3;

function isAllowedImageUrl(input: string): boolean {
  let url: URL;
  try {
    url = new URL(input);
  } catch {
    return false;
  }
  if (url.protocol !== "https:" || (url.port !== "" && url.port !== "443")) return false;
  if (url.username !== "" || url.password !== "") return false;
  const host = url.hostname.toLowerCase();
  return ALLOWED_IMAGE_HOST_SUFFIXES.some((suffix) => host === suffix || host.endsWith(`.${suffix}`));
}

function refererFor(url: string): string {
  if (url.includes("tiktok")) return "https://www.tiktok.com/";
  if (url.includes("instagram") || url.includes("fbcdn")) return "https://www.instagram.com/";
  return "";
}

async function fetchOnce(url: string, referer: string): Promise<Buffer | null> {
  const headers: Record<string, string> = { "User-Agent": USER_AGENT, Accept: ACCEPT };
  if (referer) headers.Referer = referer;
  let current = url;
  // Omdirigeringar följs för hand så att varje hopp kontrolleras mot listan
  // ovan — annars kunde en tillåten värd skicka vidare till en intern adress.
  for (let hop = 0; hop <= MAX_REDIRECTS; hop++) {
    if (!isAllowedImageUrl(current)) return null;
    const res = await fetch(current, {
      headers,
      redirect: "manual",
      signal: AbortSignal.timeout(FETCH_TIMEOUT_MS),
    });
    if (res.status >= 300 && res.status < 400) {
      const next = res.headers.get("location");
      if (!next) return null;
      current = new URL(next, current).toString();
      continue;
    }
    if (!res.ok) return null;
    const buf = Buffer.from(await res.arrayBuffer());
    if (buf.length === 0 || buf.length > MAX_IMAGE_BYTES) return null;
    await sharp(buf).metadata(); // kastar om det inte är en bild
    return buf;
  }
  return null;
}

async function fetchThumbnail(url: string | undefined): Promise<Buffer | null> {
  if (!url || !isAllowedImageUrl(url)) return null;
  const referer = refererFor(url);
  try {
    const first = await fetchOnce(url, referer);
    if (first || !referer) return first;
    return await fetchOnce(url, ""); // samma andra försök som plattformens proxy
  } catch {
    return null;
  }
}

type CardVariant = "hero" | "small";

// Mått i CSS-pixlar (bilderna renderas i 2x för skarpa skärmar).
/** Hörnradie i CSS-pixlar. */
export const CARD_RADIUS: Record<CardVariant, number> = { hero: 18, small: 16 };

// Den stora bilden har samma 9:16-format som ett inlägg i TikTok och Reels.
export const CARD_SIZES: Record<CardVariant, { width: number; height: number }> = {
  hero: { width: 260, height: 462 },
  small: { width: 266, height: 340 },
};

export interface TrendCardInfo {
  thumbnailUrl?: string;
  platform: string;
  /** 1 = veckans hetaste trend. */
  rank: number;
  /** Etiketter längst ned på bilden, t.ex. ["2,4 mn visningar", "14,2 % engagemang"]. */
  badges: string[];
  /** Bara den stora bilden: kreatören och siffrorna, som i appen. */
  creator?: string;
  likes?: string;
  views?: string;
}

const PLATFORM_LABEL: Record<string, string> = { tiktok: "TikTok", instagram: "Instagram" };
const PLATFORM_ICON: Record<string, string> = { tiktok: TIKTOK_ICON_PATH, instagram: INSTAGRAM_ICON_PATH };

// Ljus "chip" med mjuk skugga — läsbar på både ljusa och mörka foton utan att
// fotot behöver tonas. Samma stil som etiketter i moderna appar.
function chip(x: number, y: number, label: string, size: number, icon?: string): string {
  const padX = size * 0.8;
  const h = size * 2.1;
  const iconSize = icon ? size * 1.1 : 0;
  const gap = icon ? size * 0.42 : 0;
  const w = padX * 2 + iconSize + gap + textWidth(label, size);
  const baseline = y + h / 2 + size * 0.36;
  const iconSvg = icon
    ? `<path transform="translate(${(x + padX).toFixed(1)} ${(y + (h - iconSize) / 2).toFixed(1)}) scale(${(iconSize / 24).toFixed(3)})" d="${icon}" fill="#14101f"/>`
    : "";
  return `<rect x="${x.toFixed(1)}" y="${y}" width="${w.toFixed(1)}" height="${h}" rx="${h / 2}" fill="#ffffff" fill-opacity="0.96" filter="url(#chipShadow)"/>
  ${iconSvg}
  ${textPaths(label, size, x + padX + iconSize + gap, baseline, "#14101f")}`;
}

// Ikoner till den stora bilden (24×24).
const HEART_PATH =
  "M12 21.35l-1.45-1.32C5.4 15.36 2 12.28 2 8.5 2 5.42 4.42 3 7.5 3c1.74 0 3.41.81 4.5 2.09C13.09 3.81 14.76 3 16.5 3 19.58 3 22 5.42 22 8.5c0 3.78-3.4 6.86-8.55 11.54L12 21.35z";
const PLAY_PATH = "M8 5.14v13.72a1 1 0 0 0 1.52.85l10.6-6.86a1 1 0 0 0 0-1.7L9.52 4.29A1 1 0 0 0 8 5.14z";

/** Kortar texten med … så att den ryms på maxWidth. */
function fitText(text: string, size: number, maxWidth: number): string {
  if (textWidth(text, size) <= maxWidth) return text;
  let t = text;
  while (t.length > 1 && textWidth(`${t}…`, size) > maxWidth) t = t.slice(0, -1);
  return `${t.trimEnd()}…`;
}

// Den stora bilden ska se ut som inlägget i appen: stående 9:16, en
// play-knapp i mitten, likes och visningar i en kolumn till höger och
// kreatören längst ned, på en svag mörk toning så att texten syns.
function heroOverlaySvg(info: TrendCardInfo, w: number, h: number, hasPhoto: boolean): string {
  const k = 2;
  const pad = 12 * k;
  const key = info.platform.toLowerCase();
  const platformChip = chip(pad, pad, PLATFORM_LABEL[key] ?? info.platform, 12 * k, PLATFORM_ICON[key]);

  const play = `<circle cx="${w / 2}" cy="${h / 2}" r="${26 * k}" fill="#000000" fill-opacity="0.32"/>
  <path transform="translate(${w / 2 - 13 * k} ${h / 2 - 14 * k}) scale(${(28 * k) / 24})" d="${PLAY_PATH}" fill="#ffffff" fill-opacity="0.95"/>`;

  // Kolumnen till höger: ikon med siffran under, som i TikTok och Reels.
  const railX = w - pad - 15 * k;
  const iconSize = 26 * k;
  const numSize = 11 * k;
  const railItems: { icon: string; label: string }[] = [];
  if (info.likes) railItems.push({ icon: HEART_PATH, label: info.likes });
  if (info.views) railItems.push({ icon: PLAY_PATH, label: info.views });
  const railStep = 54 * k;
  const railTop = h - 64 * k - railItems.length * railStep;
  const rail = railItems
    .map((item, i) => {
      const y = railTop + i * railStep;
      return `<path transform="translate(${(railX - iconSize / 2).toFixed(1)} ${y.toFixed(1)}) scale(${(iconSize / 24).toFixed(3)})" d="${item.icon}" fill="#ffffff"/>
  ${textPaths(item.label, numSize, railX - textWidth(item.label, numSize) / 2, y + iconSize + 15 * k, "#ffffff")}`;
    })
    .join("");

  const handle = info.creator ? fitText(info.creator, 13 * k, w - pad * 2 - 40 * k) : "";
  const creatorText = handle ? textPaths(handle, 13 * k, pad, h - pad - 4 * k, "#ffffff") : "";

  const noPhoto = hasPhoto
    ? ""
    : `${textPaths("Ingen bild tillgänglig", 11 * k, w / 2 - textWidth("Ingen bild tillgänglig", 11 * k) / 2, h / 2 + 52 * k, "#ffffff")}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <filter id="chipShadow" x="-20%" y="-40%" width="140%" height="200%">
      <feDropShadow dx="0" dy="${1.5 * k}" stdDeviation="${3 * k}" flood-color="#000000" flood-opacity="0.22"/>
    </filter>
    <filter id="textShadow" x="-10%" y="-10%" width="120%" height="120%">
      <feDropShadow dx="0" dy="${1 * k}" stdDeviation="${2 * k}" flood-color="#000000" flood-opacity="0.45"/>
    </filter>
    <linearGradient id="fade" x1="0" y1="0" x2="0" y2="1">
      <stop offset="0" stop-color="#000000" stop-opacity="0"/>
      <stop offset="1" stop-color="#000000" stop-opacity="0.55"/>
    </linearGradient>
  </defs>
  <rect x="0" y="${h * 0.62}" width="${w}" height="${h * 0.38}" fill="url(#fade)"/>
  ${noPhoto}
  ${play}
  <g filter="url(#textShadow)">${rail}${creatorText}</g>
  ${platformChip}
</svg>`;
}

function cardOverlaySvg(info: TrendCardInfo, variant: CardVariant, w: number, h: number, hasPhoto: boolean): string {
  if (variant === "hero") return heroOverlaySvg(info, w, h, hasPhoto);
  const k = 2; // 2x
  const pad = 12 * k;
  const size = 14 * k;
  const key = info.platform.toLowerCase();

  // De små korten visar plattformen och engagemanget i hörnen.
  const platformChip = chip(pad, pad, PLATFORM_LABEL[key] ?? info.platform, size, PLATFORM_ICON[key]);
  const statChip = info.badges[0] ? chip(pad, h - pad - size * 2.1, info.badges[0], size) : "";

  const noPhoto = hasPhoto
    ? ""
    : `<path transform="translate(${w / 2 - 24 * k} ${h / 2 - 34 * k}) scale(${(48 * k) / 24})" d="${PLATFORM_ICON[key] ?? ""}" fill="#ffffff" fill-opacity="0.9"/>
  ${textPaths("Ingen bild tillgänglig", 11 * k, w / 2 - textWidth("Ingen bild tillgänglig", 11 * k) / 2, h / 2 + 34 * k, "#ffffff")}`;

  return `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}" viewBox="0 0 ${w} ${h}">
  <defs>
    <filter id="chipShadow" x="-20%" y="-40%" width="140%" height="200%">
      <feDropShadow dx="0" dy="${1.5 * k}" stdDeviation="${3 * k}" flood-color="#000000" flood-opacity="0.22"/>
    </filter>
  </defs>
  ${noPhoto}
  ${platformChip}
  ${statChip}
</svg>`;
}

function roundedMask(w: number, h: number, r: number): Buffer {
  return Buffer.from(
    `<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}"><rect width="${w}" height="${h}" rx="${r}" fill="#fff"/></svg>`
  );
}

function platformBackground(platform: string, w: number, h: number): Buffer {
  const fill =
    platform.toLowerCase() === "instagram"
      ? `<defs><linearGradient id="g" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#fcb045"/><stop offset="0.5" stop-color="#fd1d1d"/><stop offset="1" stop-color="#833ab4"/></linearGradient></defs><rect width="${w}" height="${h}" fill="url(#g)"/>`
      : `<rect width="${w}" height="${h}" fill="#151124"/>`;
  return Buffer.from(`<svg xmlns="http://www.w3.org/2000/svg" width="${w}" height="${h}">${fill}</svg>`);
}

// Samma trend visas för alla prenumeranter i en nisch — bygg varje kort en
// gång per körning i stället för en gång per mottagare.
const cardCache = new Map<string, Promise<Buffer>>();
const CARD_CACHE_MAX = 200;

export function renderTrendCardImage(info: TrendCardInfo, variant: CardVariant): Promise<Buffer> {
  const key = JSON.stringify([variant, info]);
  const cached = cardCache.get(key);
  if (cached) return cached;
  if (cardCache.size >= CARD_CACHE_MAX) cardCache.clear();
  const pending = fetchThumbnail(info.thumbnailUrl).then((photo) => renderTrendCardFromPhoto(photo, info, variant));
  pending.catch(() => cardCache.delete(key));
  cardCache.set(key, pending);
  return pending;
}

async function trimBars(photo: Buffer): Promise<Buffer> {
  try {
    const meta = await sharp(photo, { failOn: "none" }).metadata();
    const { data, info } = await sharp(photo, { failOn: "none" })
      .trim({ threshold: 14 })
      .toBuffer({ resolveWithObject: true });
    const before = (meta.width ?? 0) * (meta.height ?? 0);
    const after = info.width * info.height;
    // Bara om fälten var tydliga, och aldrig om nästan hela bilden försvann.
    if (before > 0 && after < before * 0.92 && after > before * 0.3) return data;
  } catch {
    // Helt enfärgad bild eller okänt format: använd originalet.
  }
  return photo;
}

/** Bygger kortet av en redan hämtad bild (null = plattformsfärgad ruta). */
export async function renderTrendCardFromPhoto(
  photo: Buffer | null,
  info: TrendCardInfo,
  variant: CardVariant
): Promise<Buffer> {
  const { width, height } = CARD_SIZES[variant];
  const w = width * 2;
  const h = height * 2;

  // Omslag med en liggande video har ofta enfärgade fält över och under.
  // På den stående bilden klipps de bort så att videon fyller rutan, som i appen.
  if (photo && variant === "hero") photo = await trimBars(photo);

  const base = photo
    ? sharp(photo, { failOn: "none" })
        .resize(w, h, { fit: "cover", position: "attention", kernel: "lanczos3" })
        .modulate({ saturation: 1.04 })
        .sharpen({ sigma: 0.8, m1: 0.6, m2: 0.4 })
    : sharp(platformBackground(info.platform, w, h));

  const card = await base
    .composite([{ input: Buffer.from(cardOverlaySvg(info, variant, w, h, Boolean(photo))) }])
    .png()
    .toBuffer();

  // Runda hörn mot vit bakgrund (mejlet är vitt), sparat som JPEG — liten fil.
  const rounded = await sharp(card)
    .composite([{ input: roundedMask(w, h, CARD_RADIUS[variant] * 2), blend: "dest-in" }])
    .png()
    .toBuffer();
  return sharp({ create: { width: w, height: h, channels: 3, background: "#ffffff" } })
    .composite([{ input: rounded }])
    .jpeg({ quality: 88, mozjpeg: true, chromaSubsampling: "4:4:4" })
    .toBuffer();
}

// ---------------------------------------------------------------------------
// Statiska bilder: logga, sociala ikoner, hjärta
// ---------------------------------------------------------------------------

async function svgToPng(svg: string): Promise<Buffer> {
  return sharp(Buffer.from(svg)).png().toBuffer();
}

function socialIconSvg(kind: "linkedin" | "instagram" | "tiktok"): string {
  const size = 64; // 2x av 32 px
  const bg =
    kind === "linkedin"
      ? `<circle cx="32" cy="32" r="32" fill="#0a66c2"/>`
      : kind === "instagram"
        ? `<defs><linearGradient id="ig" x1="0" y1="1" x2="1" y2="0"><stop offset="0" stop-color="#feda75"/><stop offset="0.35" stop-color="#fa7e1e"/><stop offset="0.6" stop-color="#d62976"/><stop offset="1" stop-color="#4f5bd5"/></linearGradient></defs><circle cx="32" cy="32" r="32" fill="url(#ig)"/>`
        : `<circle cx="32" cy="32" r="32" fill="#111111"/>`;
  const glyph =
    kind === "linkedin"
      ? textPaths("in", 34, 32 - textWidth("in", 34) / 2, 44, "#ffffff")
      : `<path transform="translate(18 18) scale(${28 / 24})" d="${kind === "instagram" ? INSTAGRAM_ICON_PATH : TIKTOK_ICON_PATH}" fill="#ffffff"/>`;
  return `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 64 64">${bg}${glyph}</svg>`;
}

function heartSvg(): string {
  // Lila hjärta med tre "glitter"-streck ovanför, som i designen. 2x av 56×44.
  return `<svg xmlns="http://www.w3.org/2000/svg" width="112" height="88" viewBox="0 0 112 88">
  <g stroke="#3b1d8f" stroke-width="3" stroke-linecap="round">
    <path d="M56 6v12"/><path d="M34 14l7 9"/><path d="M78 14l-7 9"/>
    <path d="M22 34h12"/><path d="M78 34h12"/>
  </g>
  <path d="M56 82C41 70 30 61 30 48.5 30 40 36.5 34 44 34c5 0 9.3 2.6 12 6.6C58.7 36.6 63 34 68 34c7.5 0 14 6 14 14.5C82 61 71 70 56 82z" fill="#7b3fe4"/>
</svg>`;
}

let staticCache: Promise<InlineImage[]> | null = null;

/** Logga, sociala ikoner och hjärta — samma i varje mejl, byggs en gång per process. */
export function staticEmailImages(): Promise<InlineImage[]> {
  if (!staticCache) {
    staticCache = (async () => {
      const png = (contentId: string, content: Buffer): InlineImage => ({
        contentId,
        filename: `${contentId}.png`,
        contentType: "image/png",
        content,
      });
      return [
        png("some-logo", Buffer.from(LOGO_PNG_BASE64, "base64")),
        png("icon-linkedin", await svgToPng(socialIconSvg("linkedin"))),
        png("icon-instagram", await svgToPng(socialIconSvg("instagram"))),
        png("icon-tiktok", await svgToPng(socialIconSvg("tiktok"))),
        png("icon-heart", await svgToPng(heartSvg())),
      ];
    })().catch((err) => {
      staticCache = null;
      throw err;
    });
  }
  return staticCache;
}
