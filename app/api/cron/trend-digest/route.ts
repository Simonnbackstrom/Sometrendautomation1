import { NextRequest, NextResponse } from "next/server";
import { renderTrendsEmail, TRENDS_URL } from "@/lib/email/template";
import { sendTrendDigest } from "@/lib/email/send";
import { getIsoWeek } from "@/lib/email/iso-week";
import { getActiveSubscribers, getTrendsForNiches, getUserIndustryByEmail, type Subscriber } from "@/lib/trend-data";
import { industryToBranch } from "@/lib/industry";
import type { TrendItem } from "@/lib/email/types";
import { hasAlreadySent, logDigestResult } from "@/lib/digest-log";
import {
  getMockSubscribers,
  getMockTrendsForNiches,
  mockHasAlreadySent,
  mockLogDigestResult,
  mockSendTrendDigest,
} from "@/lib/mock-digest";

// sharp (bildbygget) kräver Node-runtime. Ett utskick bygger och skickar ett
// mejl per mottagare, så ge funktionen gott om tid.
export const runtime = "nodejs";
export const maxDuration = 300;

const APP_BASE_URL = process.env.APP_BASE_URL ?? "https://app.somesoftware.io";

// When on, the route never touches Supabase or Resend — it runs entirely on
// hardcoded fixture data and logs to the console instead of sending/writing.
const MOCK_MODE = process.env.MOCK_MODE === "true";

// Independent of MOCK_MODE: if a real Resend key is configured, actually send.
const REAL_SEND = Boolean(process.env.RESEND_API_KEY);

function isAuthorized(request: NextRequest): boolean {
  const key = process.env.INTERNAL_API_KEY;
  if (!key) return false; // this route must never run without an explicitly configured key
  return request.headers.get("x-internal-api-key") === key;
}

interface RequestBody {
  dryRun?: boolean;
  /**
   * Testutskick: skicka ETT mejl till den här adressen. Är adressen en
   * mottagare i SoMe används hennes/hans egen valda bransch; annars måste
   * testIndustry anges. Testutskick loggas aldrig och använder aldrig en
   * annan kunds namn eller uppgifter.
   */
  testEmail?: string;
  /** Bransch för testutskicket, t.ex. "Fashion & Style" (vinner över mottagarens egen). */
  testIndustry?: string;
  /** Namn i "Hej <namn>!" för testutskicket. */
  testName?: string;
  /**
   * Bara med testEmail: skicka inget, returnera mejlet som HTML med bilderna
   * inbäddade (previewHtml) för förhandsvisning i webbläsaren.
   */
  previewOnly?: boolean;
  weekNumber?: number;
  year?: number;
  fromName?: string;
  fromEmail?: string;
  replyTo?: string;
}

async function parseBody(request: NextRequest): Promise<RequestBody> {
  try {
    const raw = (await request.json()) as unknown;
    if (typeof raw !== "object" || raw === null) return {};
    const b = raw as Record<string, unknown>;
    const str = (v: unknown) => (typeof v === "string" && v.trim() ? v.trim() : undefined);
    return {
      dryRun: b.dryRun === true,
      testEmail: str(b.testEmail),
      testIndustry: str(b.testIndustry),
      testName: str(b.testName),
      previewOnly: b.previewOnly === true,
      weekNumber: typeof b.weekNumber === "number" ? b.weekNumber : undefined,
      year: typeof b.year === "number" ? b.year : undefined,
      fromName: str(b.fromName),
      fromEmail: str(b.fromEmail),
      replyTo: str(b.replyTo),
    };
  } catch {
    return {};
  }
}

const TEST_ID = "test";

export async function POST(request: NextRequest) {
  if (!isAuthorized(request)) {
    return NextResponse.json({ error: "unauthorized" }, { status: 401 });
  }

  const body = await parseBody(request);
  if (body.dryRun && !body.testEmail) {
    return NextResponse.json({ error: "dryRun requires testEmail" }, { status: 400 });
  }

  const now = getIsoWeek();
  const week = body.weekNumber ?? now.week;
  const year = body.year ?? now.year;

  let allSubscribers: Subscriber[];
  try {
    allSubscribers = MOCK_MODE ? await getMockSubscribers() : await getActiveSubscribers();
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed to load subscribers";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  let subscribers: Subscriber[] = allSubscribers;
  let testInfo:
    | { matchedRecipient: boolean; matchedUser: boolean; industryRaw: string | null; branch: string | null }
    | undefined;

  if (body.testEmail) {
    // Testutskick till en egen adress: använd den bransch adressen har valt i
    // SoMe — även om kontot inte prenumererar (bara för test, aldrig för
    // vanliga utskick). testIndustry vinner om den anges.
    let own: { name: string; industryRaw: string | null; niche: string | null; unsubscribeToken?: string } | null =
      allSubscribers.find((s) => s.email.toLowerCase() === body.testEmail!.toLowerCase()) ?? null;
    const matchedRecipient = Boolean(own);
    if (!own && !MOCK_MODE) {
      try {
        own = await getUserIndustryByEmail(body.testEmail);
      } catch (err) {
        const message = err instanceof Error ? err.message : "failed to load user industry";
        return NextResponse.json({ error: message }, { status: 500 });
      }
    }
    const industryRaw = body.testIndustry ?? own?.industryRaw ?? null;
    const branch = body.testIndustry ? industryToBranch(body.testIndustry) : (own?.niche ?? null);
    testInfo = { matchedRecipient, matchedUser: Boolean(own), industryRaw, branch };
    if (!branch) {
      return NextResponse.json(
        {
          error: own
            ? "testEmail har ingen vald bransch i SoMe – ange testIndustry"
            : "testEmail har inget SoMe-konto – ange testIndustry, t.ex. \"Fitness\"",
          test: testInfo,
        },
        { status: 400 }
      );
    }
    subscribers = [
      {
        id: TEST_ID,
        email: body.testEmail,
        name: body.testName ?? own?.name ?? "",
        niche: branch,
        industryRaw,
        unsubscribeToken: own?.unsubscribeToken ?? "test",
      },
    ];
  }

  // Riktiga trender ur SoMe:s trends-tabell (bara TikTok + Instagram), en
  // gång per bransch — inte en gång per mottagare.
  const branches = Array.from(new Set(subscribers.map((s) => s.niche).filter((n): n is string => Boolean(n))));
  let trendsByNiche: Map<string, TrendItem[]>;
  try {
    trendsByNiche = MOCK_MODE ? await getMockTrendsForNiches() : await getTrendsForNiches(branches);
  } catch (err) {
    const message = err instanceof Error ? err.message : "failed to load trends";
    return NextResponse.json({ error: message }, { status: 500 });
  }

  const result = {
    mockMode: MOCK_MODE,
    realSend: REAL_SEND,
    dryRun: Boolean(body.dryRun),
    week,
    year,
    recipients: subscribers.length,
    sent: 0,
    skipped: 0,
    /** Varför mottagare hoppades över (ingen bransch vald, inga trender, redan skickat). */
    skippedReasons: { noIndustry: 0, noTrends: 0, alreadySent: 0 },
    failed: 0,
    /** Antal skickade mejl per trendbransch. */
    sentPerBranch: {} as Record<string, number>,
    /** Branscher som saknade trender — användarna där fick inget mejl. */
    branchesWithoutTrends: [] as string[],
    errors: [] as string[],
    test: testInfo,
    emails: [] as { to: string; subject: string; html: string; text: string }[],
    previewHtml: undefined as string | undefined,
  };

  for (const branch of branches) {
    if ((trendsByNiche.get(branch) ?? []).length === 0) result.branchesWithoutTrends.push(branch);
  }

  for (const subscriber of subscribers) {
    const isTest = subscriber.id === TEST_ID;
    // Testutskick loggas aldrig (och har inget riktigt användar-id).
    const shouldLog = !isTest && !body.dryRun;
    try {
      // Ingen vald bransch → inget mejl. Hellre inget än trender från fel bransch.
      if (!subscriber.niche) {
        result.skipped++;
        result.skippedReasons.noIndustry++;
        continue;
      }

      if (shouldLog) {
        const alreadySent = MOCK_MODE
          ? await mockHasAlreadySent(subscriber.id, week, year)
          : await hasAlreadySent(subscriber.id, week, year);
        if (alreadySent) {
          result.skipped++;
          result.skippedReasons.alreadySent++;
          continue;
        }
      }

      const trends = trendsByNiche.get(subscriber.niche) ?? [];
      if (trends.length === 0) {
        result.skipped++;
        result.skippedReasons.noTrends++;
        continue;
      }

      const emailData = {
        recipientName: subscriber.name,
        niche: subscriber.niche,
        weekNumber: week,
        trends,
        ctaUrl: TRENDS_URL,
        unsubscribeUrl: `${APP_BASE_URL}/unsubscribe?t=${subscriber.unsubscribeToken}`,
        fromName: body.fromName,
        fromEmail: body.fromEmail,
        replyTo: body.replyTo,
      };

      // Förhandsvisning av testmejlet: inget skickas.
      if (isTest && body.previewOnly) {
        result.previewHtml = (await renderTrendsEmail(emailData, { imageMode: "data-uri" })).html;
        continue;
      }

      const email = await renderTrendsEmail(emailData);

      const sendParams = {
        to: subscriber.email,
        subject: email.subject,
        html: email.html,
        text: email.text,
        fromName: email.fromName,
        fromEmail: email.fromEmail,
        replyTo: email.replyTo,
        attachments: email.attachments,
        oneClickUnsubscribeUrl: isTest
          ? undefined
          : `${APP_BASE_URL}/api/trend-digest/unsubscribe?t=${subscriber.unsubscribeToken}`,
      };
      if (REAL_SEND) {
        await sendTrendDigest(sendParams);
      } else {
        await mockSendTrendDigest(sendParams);
      }

      if (shouldLog) {
        const logParams = { subscriberId: subscriber.id, week, year, status: "sent" as const, branch: subscriber.niche };
        if (MOCK_MODE) {
          await mockLogDigestResult(logParams);
        } else {
          await logDigestResult(logParams);
        }
      }
      result.sent++;
      result.sentPerBranch[subscriber.niche] = (result.sentPerBranch[subscriber.niche] ?? 0) + 1;
      if (MOCK_MODE) {
        result.emails.push({ to: subscriber.email, subject: email.subject, html: email.html, text: email.text });
      }
    } catch (err) {
      const message = err instanceof Error ? err.message : "unknown error";
      result.failed++;
      // Användar-id i stället för e-post: svaret hamnar i n8n:s körlogg.
      result.errors.push(`${isTest ? "test" : subscriber.id}: ${message}`);
      if (shouldLog) {
        const logParams = {
          subscriberId: subscriber.id,
          week,
          year,
          status: "failed" as const,
          error: message,
          branch: subscriber.niche,
        };
        const write = MOCK_MODE ? mockLogDigestResult(logParams) : logDigestResult(logParams);
        await write.catch(() => {});
      }
    }
  }

  return NextResponse.json(result);
}
