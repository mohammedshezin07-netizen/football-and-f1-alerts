/**
 * Fast, client-side typo-tolerant fuzzy search engine for APEX // PITCH.
 * Supports diacritic stripping, alias/abbreviation expansion, token matching,
 * subsequence matching, and Damerau-Levenshtein distance with tiered ranking.
 */

export function normalizeFuzzyText(raw: string): string {
  return (raw || '')
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '')
    .toLowerCase()
    .replace(/[^a-z0-9\s]/g, ' ')
    .replace(/\s+/g, ' ')
    .trim();
}

function compactText(normalized: string): string {
  return normalized.replace(/\s+/g, '');
}

/**
 * Common sports aliases, abbreviations, and shorthand names.
 * Maps normalized shorthand -> expanded search keywords.
 */
const ALIAS_EXPANSIONS: Record<string, string[]> = {
  // Football clubs
  mci: ['manchester city', 'man city'],
  'man city': ['manchester city', 'mci'],
  mancity: ['manchester city', 'mci'],
  'man cty': ['manchester city', 'mci'],
  city: ['manchester city', 'mumbai city', 'leicester city'],
  mun: ['manchester united', 'man utd'],
  'man utd': ['manchester united', 'mun'],
  manutd: ['manchester united', 'mun'],
  manu: ['manchester united', 'mun'],
  barca: ['barcelona', 'fc barcelona', 'bar'],
  fcb: ['barcelona', 'fc barcelona', 'bayern'],
  rma: ['real madrid', 'madrid'],
  real: ['real madrid'],
  atm: ['atletico madrid', 'atletico'],
  atleti: ['atletico madrid'],
  ars: ['arsenal', 'gunners'],
  liv: ['liverpool', 'reds'],
  che: ['chelsea', 'blues'],
  tot: ['tottenham', 'spurs'],
  spurs: ['tottenham hotspur', 'tot'],
  psg: ['paris saint germain', 'paris'],
  bay: ['bayern munich', 'bayern'],
  bvb: ['borussia dortmund', 'dortmund'],
  int: ['inter milan', 'internazionale', 'inter'],
  acm: ['ac milan', 'milan'],
  juv: ['juventus', 'juve'],
  juve: ['juventus'],
  san: ['santos', 'santos fc'],
  kbfc: ['kerala blasters', 'blasters', 'ker'],
  ker: ['kerala blasters', 'kbfc'],
  blasters: ['kerala blasters', 'kbfc'],
  mbsg: ['mohun bagan', 'mohun bagan super giant'],
  ebfc: ['east bengal'],
  bfc: ['bengaluru fc', 'bengaluru'],
  mcfc: ['mumbai city'],
  fcg: ['fc goa', 'goa'],
  ofc: ['odisha fc', 'odisha'],
  neufc: ['northeast united'],
  jfc: ['jamshedpur fc'],
  pfc: ['punjab fc'],
  hyderabad: ['hyderabad fc', 'hyd'],
  wol: ['wolverhampton', 'wolves'],
  whu: ['west ham'],
  new: ['newcastle'],
  bha: ['brighton'],
  avl: ['aston villa', 'villa'],
  nfo: ['nottingham forest', 'forest'],
  cry: ['crystal palace'],

  // F1 Drivers & Constructors
  ver: ['max verstappen', 'verstappen'],
  mv: ['max verstappen'],
  ham: ['lewis hamilton', 'hamilton'],
  lh: ['lewis hamilton'],
  lec: ['charles leclerc', 'leclerc'],
  nor: ['lando norris', 'norris'],
  pia: ['oscar piastri', 'piastri'],
  rus: ['george russell', 'russell'],
  ant: ['kimi antonelli', 'antonelli'],
  alo: ['fernando alonso', 'alonso'],
  sai: ['carlos sainz', 'sainz'],
  alb: ['alex albon', 'albon'],
  gas: ['pierre gasly', 'gasly'],
  oco: ['esteban ocon', 'ocon'],
  tsu: ['yuki tsunoda', 'tsunoda'],
  law: ['liam lawson', 'lawson'],
  bea: ['oliver bearman', 'bearman'],
  hul: ['nico hulkenberg', 'hulkenberg'],
  bor: ['gabriel bortoleto', 'bortoleto'],
  had: ['isack hadjar', 'hadjar'],
  col: ['franco colapinto', 'colapinto'],
  rbr: ['red bull', 'red bull racing'],
  rb: ['red bull', 'racing bulls', 'vcarb'],
  fer: ['ferrari', 'scuderia ferrari'],
  mcl: ['mclaren'],
  mer: ['mercedes', 'merc'],
  merc: ['mercedes'],
  amr: ['aston martin'],
  alp: ['alpine'],
  wil: ['williams'],
  haa: ['haas'],
  vcarb: ['racing bulls', 'rb'],
  sau: ['sauber', 'audi', 'kick sauber'],
  audi: ['sauber', 'audi'],
  cad: ['cadillac'],

  // F1 Grand Prix shorthand
  sgp: ['singapore', 'marina bay'],
  uae: ['abu dhabi', 'yas marina'],
  usa: ['united states', 'austin', 'cota', 'miami', 'las vegas'],
  uk: ['british', 'silverstone', 'great britain'],
  gb: ['british', 'silverstone', 'great britain'],
  aus: ['australia', 'melbourne', 'albert park'],
  jpn: ['japan', 'suzuka'],
  bra: ['brazil', 'sao paulo', 'interlagos'],
  esp: ['spain', 'spanish', 'madrid', 'barcelona'],
  ita: ['italy', 'monza', 'imola'],
  mex: ['mexico', 'mexico city'],
  aze: ['azerbaijan', 'baku'],
  tur: ['turkiye', 'turkey', 'istanbul'],
};

/**
 * Optimal string alignment / Damerau-Levenshtein distance with early bailout.
 * Treats adjacent transpositions ("ferari" <-> "ferrari", "barselona") as cost 1.
 */
export function damerauLevenshtein(a: string, b: string): number {
  const m = a.length;
  const n = b.length;
  if (m === 0) return n;
  if (n === 0) return m;
  if (Math.abs(m - n) > 4) return Math.abs(m - n) + 1;

  const dp: number[][] = Array.from({ length: m + 1 }, () => new Array<number>(n + 1).fill(0));
  for (let i = 0; i <= m; i++) dp[i][0] = i;
  for (let j = 0; j <= n; j++) dp[0][j] = j;

  for (let i = 1; i <= m; i++) {
    for (let j = 1; j <= n; j++) {
      const cost = a[i - 1] === b[j - 1] ? 0 : 1;
      dp[i][j] = Math.min(
        dp[i - 1][j] + 1,
        dp[i][j - 1] + 1,
        dp[i - 1][j - 1] + cost
      );
      if (i > 1 && j > 1 && a[i - 1] === b[j - 2] && a[i - 2] === b[j - 1]) {
        dp[i][j] = Math.min(dp[i][j], dp[i - 2][j - 2] + 1);
      }
    }
  }
  return dp[m][n];
}

function maxAllowedEdits(len: number): number {
  if (len <= 3) return 0;
  if (len <= 6) return 1;
  if (len <= 10) return 2;
  return 3;
}

function isOrderedSubsequence(needle: string, haystack: string): boolean {
  if (needle.length === 0) return true;
  if (needle.length > haystack.length) return false;
  let ni = 0;
  for (let hi = 0; hi < haystack.length && ni < needle.length; hi++) {
    if (haystack[hi] === needle[ni]) ni++;
  }
  return ni === needle.length;
}

function scoreSingleQueryVariant(query: string, rawCandidates: string[]): number {
  if (!query) return 1;
  const qCompact = compactText(query);
  const qTokens = query.split(' ').filter(Boolean);

  let bestScore = 0;

  for (const raw of rawCandidates) {
    const c = normalizeFuzzyText(raw);
    if (!c) continue;
    const cCompact = compactText(c);
    const cWords = c.split(' ').filter(Boolean);

    // 1. Exact match
    if (c === query || cCompact === qCompact) {
      return 100;
    }

    // 2. Exact prefix match
    if (c.startsWith(query) || cCompact.startsWith(qCompact)) {
      bestScore = Math.max(bestScore, 90);
      continue;
    }

    // 3. Exact word match / word prefix match
    if (cWords.some((w) => w === query)) {
      bestScore = Math.max(bestScore, 82);
      continue;
    }
    if (cWords.some((w) => w.startsWith(query))) {
      bestScore = Math.max(bestScore, 74);
      continue;
    }

    // 4. Direct substring match
    if (c.includes(query) || (qCompact.length >= 3 && cCompact.includes(qCompact))) {
      bestScore = Math.max(bestScore, 64);
      continue;
    }

    // 5. Strict Multi-Token Matching: ALL query tokens must match words inside this SINGLE candidate
    if (qTokens.length > 0 && cWords.length > 0) {
      let tokenHits = 0;
      let tokenScoreSum = 0;
      for (const qt of qTokens) {
        let bestTok = 0;
        for (const cw of cWords) {
          if (cw === qt) {
            bestTok = 1.0;
            break;
          }
          if (cw.startsWith(qt) && (qTokens.length === 1 || qt.length >= 2)) {
            bestTok = Math.max(bestTok, 0.92);
            continue;
          }
          // Only allow interior substring match for single-token queries >= 3 chars
          if (qTokens.length === 1 && cw.includes(qt) && qt.length >= 3) {
            bestTok = Math.max(bestTok, 0.78);
            continue;
          }
          const maxEd = maxAllowedEdits(Math.max(qt.length, cw.length));
          if (maxEd > 0 && Math.abs(qt.length - cw.length) <= maxEd) {
            const dist = damerauLevenshtein(qt, cw);
            if (dist <= maxEd) {
              const sim = 1 - dist / Math.max(qt.length, cw.length);
              // Tight threshold (0.67) prevents unrelated words like "city" matching "united"
              if (sim >= 0.67) {
                bestTok = Math.max(bestTok, 0.75 * sim);
              }
            }
          }
          // Subsequence fallback for genuine abbreviations ("cty" -> "city", "blster" -> "blasters")
          if (
            bestTok === 0 &&
            qt.length >= 3 &&
            qt.length < cw.length &&
            cw[0] === qt[0] &&
            isOrderedSubsequence(qt, cw) &&
            qt.length / cw.length >= 0.62
          ) {
            bestTok = Math.max(bestTok, 0.66);
          }
        }
        if (bestTok > 0) {
          tokenHits++;
          tokenScoreSum += bestTok;
        }
      }

      if (tokenHits === qTokens.length) {
        const avg = tokenScoreSum / qTokens.length;
        bestScore = Math.max(bestScore, Math.round(45 + avg * 30));
        continue;
      }
      // Strict: multi-word query failed to match all tokens inside this candidate — skip loose fallback
      if (qTokens.length >= 2) {
        continue;
      }
    }

    // 6. Full-string compact fuzzy match (e.g. "mancity", "verstapen", "barselona", "singapor")
    if (qCompact.length >= 3 && cCompact.length >= 3) {
      const lenDiff = Math.abs(qCompact.length - cCompact.length);
      const maxEd = maxAllowedEdits(Math.max(qCompact.length, cCompact.length));
      if (maxEd > 0 && lenDiff <= maxEd) {
        const dist = damerauLevenshtein(qCompact, cCompact);
        if (dist <= maxEd) {
          const sim = 1 - dist / Math.max(qCompact.length, cCompact.length);
          if (sim >= 0.6) {
            bestScore = Math.max(bestScore, Math.round(24 + sim * 30));
            continue;
          }
        }
      }

      // Check fuzzy match against each individual word when query is single word
      if (qTokens.length === 1) {
        for (const cw of cWords) {
          const wMax = maxAllowedEdits(Math.max(qCompact.length, cw.length));
          if (wMax > 0 && Math.abs(qCompact.length - cw.length) <= wMax) {
            const dist = damerauLevenshtein(qCompact, cw);
            if (dist <= wMax) {
              const sim = 1 - dist / Math.max(qCompact.length, cw.length);
              if (sim >= 0.62) {
                bestScore = Math.max(bestScore, Math.round(22 + sim * 28));
              }
            }
          }
        }
      }
    }
  }

  return bestScore;
}

/**
 * Returns a fuzzy relevance score from 0 (no match) to 100 (exact match).
 */
export function fuzzyScore(
  query: string,
  candidates: Array<string | undefined | null>
): number {
  const normQuery = normalizeFuzzyText(query);
  if (!normQuery) return 1;

  const cleanCandidates = candidates
    .filter((x): x is string => typeof x === 'string' && x.trim().length > 0);
  if (cleanCandidates.length === 0) return 0;

  let best = scoreSingleQueryVariant(normQuery, cleanCandidates);
  if (best >= 85) return best;

  // Check alias expansions (exact alias key or alias words)
  const expansions = ALIAS_EXPANSIONS[normQuery] || ALIAS_EXPANSIONS[compactText(normQuery)];
  if (expansions) {
    for (const expanded of expansions) {
      const s = scoreSingleQueryVariant(normalizeFuzzyText(expanded), cleanCandidates);
      if (s > 0) {
        // Keep alias hits slightly below exact literal hits but clearly high-ranked
        best = Math.max(best, Math.min(84, s));
      }
    }
  }

  return best;
}

export function matchesFuzzy(
  query: string,
  candidates: Array<string | undefined | null>
): boolean {
  return fuzzyScore(query, candidates) > 0;
}

/**
 * Filters and ranks items by fuzzy relevance score descending (preserving original order on ties).
 */
export function rankFuzzyItems<T>(
  items: T[],
  query: string,
  getCandidates: (item: T) => Array<string | undefined | null>
): T[] {
  const norm = normalizeFuzzyText(query);
  if (!norm) return items;

  const scored: Array<{ item: T; score: number; index: number }> = [];
  for (let i = 0; i < items.length; i++) {
    const score = fuzzyScore(norm, getCandidates(items[i]));
    if (score > 0) {
      scored.push({ item: items[i], score, index: i });
    }
  }

  scored.sort((a, b) => b.score - a.score || a.index - b.index);
  return scored.map((entry) => entry.item);
}
