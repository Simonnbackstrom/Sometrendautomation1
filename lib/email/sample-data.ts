import type { GenerateEmailRequest } from "./types";

// Exempeldata för /api/health, GET /api/generate-email och MOCK_MODE.
// Samma form som riktiga rader får efter rowToTrendItem (lib/trend-data.ts):
// bara TikTok/Instagram, visningar/likes/engagemang i stället för tillväxt.
// Bilderna är platshållare — i riktiga utskick kommer de från SoMe:s
// trends-tabell (somesoftwareinstatrends.b-cdn.net).
export const sampleEmailRequest: GenerateEmailRequest = {
  recipientName: "Anna",
  niche: "Fitness",
  weekNumber: 49,
  ctaUrl: "https://app.somesoftware.io/dashboard/1333/trends",
  unsubscribeUrl: "https://app.somesoftware.io/unsubscribe",
  trends: [
    {
      platform: "tiktok",
      title: "Fixa det själv tar fart",
      leadIn: "@hemmagymmet",
      description: "Ett ljudspår driver hela flödet just nu.",
      hashtags: ["hemmaträning", "fitness", "diy"],
      url: "https://www.tiktok.com/",
      views: 2_430_000,
      likes: 318_000,
      engagement: 0.142,
      thumbnailUrl:
        "https://d8j0ntlcm91z4.cloudfront.net/user_3Dfwd9pWNUaegAimaz2JGvZ7qj7/hf_20260806_090817_1b092d7c-ea66-441e-af93-3a5dfac1d47a.png",
    },
    {
      platform: "instagram",
      title: "Oredigerat innehåll tar över",
      leadIn: "@coach.lisa",
      description: "Rått och äkta slår det polerade.",
      hashtags: ["gym", "vardagsträning"],
      url: "https://www.instagram.com/",
      views: 812_000,
      likes: 54_300,
      engagement: 0.071,
      thumbnailUrl:
        "https://d8j0ntlcm91z4.cloudfront.net/user_3Dfwd9pWNUaegAimaz2JGvZ7qj7/hf_20260806_090817_f5100b1e-4d76-4e24-946f-5e9fa2fe9adc.png",
    },
    {
      platform: "tiktok",
      title: "Lugna vlogs håller kvar tittare",
      leadIn: "@lugnmorgon",
      description: "Tittarna stannar kvar länge nu.",
      hashtags: ["morgonrutin", "vlog"],
      url: "https://www.tiktok.com/",
      views: 640_000,
      likes: 71_000,
      engagement: 0.118,
      thumbnailUrl:
        "https://d8j0ntlcm91z4.cloudfront.net/user_3Dfwd9pWNUaegAimaz2JGvZ7qj7/hf_20260806_090349_3d6a91b4-1b5b-415c-a05d-3c4f972b08b0.png",
    },
    {
      platform: "instagram",
      title: "Greenscreen sprider sig snabbt",
      description: "Kreatörer bygger vidare på klipp.",
      url: "https://www.instagram.com/",
      views: 395_000,
      likes: 28_900,
      engagement: 0.064,
      thumbnailUrl:
        "https://d8j0ntlcm91z4.cloudfront.net/user_3Dfwd9pWNUaegAimaz2JGvZ7qj7/hf_20260806_090817_46ab00cf-3911-4c3f-bb12-7879ed1b73d0.png",
    },
    {
      platform: "tiktok",
      title: "Bilder som stoppar scrollen",
      description: "Sparande skjuter i höjden snabbt.",
      url: "https://www.tiktok.com/",
      views: 287_000,
      likes: 33_100,
      engagement: 0.093,
      thumbnailUrl:
        "https://d8j0ntlcm91z4.cloudfront.net/user_3Dfwd9pWNUaegAimaz2JGvZ7qj7/hf_20260806_090305_a3a1ab9c-b5d2-4b87-8913-5f7bc03a2733.png",
    },
  ],
};
