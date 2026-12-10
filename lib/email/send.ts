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
}): Promise<void> {
  const resend = getResend();
  const { error } = await resend.emails.send({
    from: `${params.fromName} <${params.fromEmail}>`,
    to: params.to,
    replyTo: params.replyTo,
    subject: params.subject,
    html: params.html,
    text: params.text,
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
