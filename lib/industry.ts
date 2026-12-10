import type { TrendPlatform } from "./email/types";

// Från användarens valda bransch till de branschnamn trenderna ligger under.
// Samma regler som plattformens trendsida, så att mejlet visar trender för
// samma bransch som användaren ser i SoMe:
//   1. brands.industry översätts med INDUSTRY_TO_BRANCH
//      (SoMe: app/dashboard/[teamId]/trends/page.tsx, industryToBranchMap)
//   2. branschnamnet utökas med plattformens alias
//      (SoMe: app/dashboard/[teamId]/trends/hooks/useTrends.ts, resolveBranches)
// Uppdatera här om tabellerna ändras i plattformen.

const INDUSTRY_TO_BRANCH: Record<string, string> = {
  "äventyr": "Adventure & Outdoors",
  "äventyr & utomhus": "Adventure & Outdoors",
  teknologi: "AI & Tech",
  ai: "AI & Tech",
  teknik: "AI & Tech",
  "skönhet": "Beauty",
  "beauty & lifestyle": "Beauty & Lifestyle",
  "livsstil & skönhet": "Beauty & Lifestyle",
  business: "Business",
  "företag": "Business",
  "business & finance": "Business & Finance",
  "finans & business": "Business & Finance",
  utbildning: "Education & Career",
  "karriär": "Education & Career",
  education: "Education & Career",
  "underhållning": "Entertainment & Music",
  musik: "Entertainment & Music",
  entertainment: "Entertainment & Music",
  popkultur: "Entertainment & Pop Culture",
  "pop culture": "Entertainment & Pop Culture",
  mode: "Fashion & Style",
  stil: "Fashion & Style",
  finans: "Finance",
  ekonomi: "Finance",
  fitness: "Fitness",
  "träning": "Fitness",
  "fitness & health": "Fitness & Health",
  "fitness & hälsa": "Fitness & Health",
  mat: "Food & Drink",
  dryck: "Food & Drink",
  gaming: "Gaming & Esports",
  spel: "Gaming & Esports",
  esports: "Gaming & Esports",
  "hälsa": "Health",
  "hälsovård": "Health",
  medicin: "Health",
  hem: "Home & Real Estate",
  fastigheter: "Home & Real Estate",
  diy: "Home & DIY",
  "home & diy": "Home & DIY",
  influencers: "Influencers",
  "påverkare": "Influencers",
  livsstil: "Lifestyle & Travel",
  resor: "Lifestyle & Travel",
  travel: "Lifestyle & Travel",
  "marknadsföring": "Marketing",
  marketing: "Marketing",
  nyheter: "News",
  news: "News",
  podcast: "Podcast",
  politik: "Politics",
  relationer: "Parenting & Relationships",
  "föräldraskap": "Parenting & Relationships",
  "personlig utveckling": "Parenting & Relationships",
  parenting: "Parenting & Relationships",
};

const INSTAGRAM_BRANCH_ALIASES: Record<string, string[]> = {
  "Education & Career": ["Education & Careers"],
  "Education & Careers": ["Education & Career"],
  "Parenting & Relationships": [],
  Business: ["Business & Finance"],
  "Business & Finance": ["Business"],
  "Entertainment & Music": ["Entertainment & Pop Culture"],
  "Entertainment & Pop Culture": ["Entertainment & Music"],
  Beauty: ["Beauty & Lifestyle"],
  "Beauty & Lifestyle": ["Beauty"],
  Fitness: ["Fitness & Health"],
  "Fitness & Health": ["Fitness"],
  Health: [],
  "Adventure & Outdoors": ["Travel & Adventure"],
  "Travel & Adventure": ["Adventure & Outdoors"],
  "AI & Tech": ["Tech & AI"],
  "Tech & AI": ["AI & Tech"],
  Influencers: [],
};

const TIKTOK_BRANCH_ALIASES: Record<string, string[]> = {
  "Entertainment & Music": ["Entertainment & Pop Culture"],
  "Entertainment & Pop Culture": ["Entertainment & Music"],
  "AI & Tech": ["Tech & AI"],
  "Tech & AI": ["AI & Tech"],
  "Adventure & Outdoors": ["Travel & Adventure"],
  "Travel & Adventure": ["Adventure & Outdoors"],
  Fitness: ["Fitness & Health"],
  "Fitness & Health": ["Fitness"],
  Business: ["Business & Finance"],
  "Business & Finance": ["Business"],
  Beauty: ["Beauty & Lifestyle"],
  "Beauty & Lifestyle": ["Beauty"],
  "Fashion & Style": ["Fashion"],
  Fashion: ["Fashion & Style"],
  "Education & Career": ["Education & Careers"],
  "Education & Careers": ["Education & Career"],
  "Parenting & Relationships": ["Relationships & Personal Development"],
  "Relationships & Personal Development": ["Parenting & Relationships"],
  "Lifestyle & Travel": ["Travel & Hospitality"],
  "Travel & Hospitality": ["Lifestyle & Travel"],
};

// Svenska namn som i plattformens branschväljare (trends/page.tsx, branchTranslations).
const BRANCH_LABELS_SV: Record<string, string> = {
  "Adventure & Outdoors": "Äventyr & Utomhus",
  "AI & Tech": "AI & Teknik",
  "Tech & AI": "AI & Teknik",
  Beauty: "Skönhet",
  "Beauty & Lifestyle": "Skönhet",
  Business: "Business",
  "Business & Finance": "Business",
  "Education & Career": "Utbildning & Karriär",
  "Education & Careers": "Utbildning & Karriär",
  "Entertainment & Music": "Underhållning & Musik",
  "Entertainment & Pop Culture": "Underhållning & Musik",
  "Fashion & Style": "Mode & Stil",
  Finance: "Finans",
  Fitness: "Fitness",
  "Fitness & Health": "Fitness",
  "Food & Drink": "Mat & Dryck",
  "Gaming & Esports": "Gaming & Esports",
  Health: "Hälsa",
  "Home & DIY": "Hem & Gör-det-själv",
  "Home & Real Estate": "Hem & Fastigheter",
  Influencers: "Influencers",
  "Lifestyle & Travel": "Livsstil & Resor",
  Marketing: "Marknadsföring",
  News: "Nyheter",
  "Parenting & Relationships": "Relationer & Personlig utveckling",
  "Relationships & Personal Development": "Relationer & Personlig utveckling",
  Podcast: "Podcast",
  Politics: "Politik",
  Retail: "Detaljhandel",
  Sports: "Sport",
  Hospitality: "Hotell & Gästfrihet",
  "Hotel & Hospitality": "Hotell & Gästfrihet",
  "Travel & Hospitality": "Hotell & Gästfrihet",
  "Travel & Adventure": "Hotell & Gästfrihet",
};

/**
 * Användarens sparade bransch (brands.industry) → trendbransch, t.ex.
 * "träning" → "Fitness", "AI & Tech" → "AI & Tech". null om ingen bransch är vald.
 * Okända värden används som de är (de kan ändå finnas som trendbransch).
 */
export function industryToBranch(industry: string | null | undefined): string | null {
  const value = industry?.trim();
  if (!value) return null;
  return INDUSTRY_TO_BRANCH[value.toLowerCase()] ?? value;
}

/** Alla branschnamn trenderna för den här branschen kan ligga under, per plattform. */
export function trendBranches(branch: string, platform: TrendPlatform): string[] {
  const base = branch.trim();
  if (!base) return [];
  const aliases = (platform === "instagram" ? INSTAGRAM_BRANCH_ALIASES : TIKTOK_BRANCH_ALIASES)[base] ?? [];
  return Array.from(new Set([base, ...aliases]));
}

/** Svenskt visningsnamn, t.ex. "Fashion & Style" → "Mode & Stil". */
export function branchLabel(branch: string): string {
  return BRANCH_LABELS_SV[branch] ?? branch;
}
