import { Resend } from "resend";
import type { EmailAttachment } from "./types";

let client: Resend | null = null;

function getResend(): Resend {
  if (client) return client;

  const key = process.env.RESEND_API_KEY;
  if (!key) {
    throw new Error("RESEND_API_KEY must be set");
  }

  client = new Resend(key);
  return client;
}

export async function sendTrendDigest(params: {
  to: string;
  subject: string;
  html: string;
  text: string;
  fromName: string;
  fromEmail: string;
  replyTo: string;
  /** Inbäddade bilder (cid:). Utan dem syns inga bilder i mejlet. */
  attachments: EmailAttachment[];
  /**
   * Adress för avregistrering med ett klick (RFC 8058). Ger Gmail och Apple
   * Mail en egen "Avregistrera"-knapp högst upp i mejlet, och Gmail kräver
   * den för massutskick.
   */
  oneClickUnsubscribeUrl?: string;
}): Promise<void> {
  const resend = getResend();
  const { error } = await resend.emails.send({
    from: `${params.fromName} <${params.fromEmail}>`,
    to: params.to,
    replyTo: params.replyTo,
    subject: params.subject,
    html: params.html,
    text: params.text,
    headers: params.oneClickUnsubscribeUrl
      ? {
          "List-Unsubscribe": `<${params.oneClickUnsubscribeUrl}>`,
          "List-Unsubscribe-Post": "List-Unsubscribe=One-Click",
        }
      : undefined,
    attachments: params.attachments.map((a) => ({
      filename: a.filename,
      content: Buffer.from(a.contentBase64, "base64"),
      contentType: a.contentType,
      contentId: a.contentId,
    })),
  });

  if (error) {
    throw new Error(error.message);
  }
}
