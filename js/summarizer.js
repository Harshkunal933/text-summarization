/**
 * Hybrid Extractive Text Summarizer (TextRank + TF-IDF + MMR Diversity)
 * Works identically in Node.js (server/tests) and modern browsers (ES Modules).
 */

const STOPWORDS = new Set([
  'a', 'about', 'above', 'after', 'again', 'against', 'all', 'am', 'an', 'and',
  'any', 'are', 'aren', 'as', 'at', 'be', 'because', 'been', 'before', 'being',
  'below', 'between', 'both', 'but', 'by', 'can', 'could', 'did', 'do', 'does',
  'doing', 'don', 'down', 'during', 'each', 'few', 'for', 'from', 'further',
  'had', 'has', 'have', 'having', 'he', 'her', 'here', 'hers', 'herself', 'him',
  'himself', 'his', 'how', 'i', 'if', 'in', 'into', 'is', 'isn', 'it', 'its',
  'itself', 'just', 'll', 'me', 'more', 'most', 'must', 'my', 'myself', 'no',
  'nor', 'not', 'now', 'of', 'off', 'on', 'once', 'only', 'or', 'other', 'our',
  'ours', 'ourselves', 'out', 'over', 'own', 're', 's', 'same', 'she', 'should',
  'so', 'some', 'such', 't', 'than', 'that', 'the', 'their', 'theirs', 'them',
  'themselves', 'then', 'there', 'these', 'they', 'this', 'those', 'through',
  'to', 'too', 'under', 'until', 'up', 've', 'very', 'was', 'we', 'were',
  'what', 'when', 'where', 'which', 'while', 'who', 'whom', 'why', 'will',
  'with', 'won', 'would', 'you', 'your', 'yours', 'yourself', 'yourselves',
  'also', 'however', 'therefore', 'thus', 'hence', 'although', 'though',
  'since', 'already', 'still', 'even', 'many', 'much', 'well', 'use', 'used',
  'using', 'make', 'made', 'like', 'one', 'two', 'first', 'new', 'may', 'might'
]);

const ABBREVIATIONS = [
  'Mr.', 'Mrs.', 'Ms.', 'Dr.', 'Prof.', 'Sr.', 'Jr.', 'St.', 'Mt.', 'vs.',
  'etc.', 'e.g.', 'i.e.', 'Fig.', 'No.', 'Vol.', 'pp.', 'Inc.', 'Ltd.', 'Corp.',
  'U.S.', 'U.K.', 'E.U.', 'a.m.', 'p.m.', 'Jan.', 'Feb.', 'Mar.', 'Apr.',
  'Aug.', 'Sept.', 'Oct.', 'Nov.', 'Dec.'
];

const PLACEHOLDER_DOT = '\uE000';

/**
 * Splits input text into clean sentences while preserving abbreviations and decimals.
 * @param {string} text
 * @returns {Array<{ text: string, start: number, end: number, index: number }>}
 */
export function splitSentences(text) {
  if (!text || typeof text !== 'string') return [];

  let masked = text;
  // Mask decimals like 3.14 or v1.2
  masked = masked.replace(/(\d)\.(\d)/g, `$1${PLACEHOLDER_DOT}$2`);
  // Mask known abbreviations (case-insensitive)
  for (const abbr of ABBREVIATIONS) {
    const escaped = abbr.replace(/\./g, '\\.');
    const regex = new RegExp(`\\b${escaped}`, 'gi');
    masked = masked.replace(regex, (match) => match.replace(/\./g, PLACEHOLDER_DOT));
  }
  // Mask initials like J. K. Rowling
  masked = masked.replace(/\b([A-Z])\./g, `$1${PLACEHOLDER_DOT}`);

  const sentences = [];
  // Match sentence chunks ending in ., !, ?, or newline boundaries
  const regex = /[^.!?\n]+(?:[.!?]+["')\]]*|$)/g;
  let match;

  while ((match = regex.exec(masked)) !== null) {
    const raw = match[0];
    const trimmed = raw.trim();
    if (!trimmed) continue;

    // Map back to original string slice so highlighting aligns 1:1
    const leadingSpaces = raw.length - raw.trimStart().length;
    const start = match.index + leadingSpaces;
    const end = start + trimmed.length;
    const originalSlice = text.slice(start, end).trim();

    if (originalSlice.length > 0) {
      sentences.push({
        text: originalSlice,
        start,
        end: start + originalSlice.length,
        index: sentences.length
      });
    }
  }

  return sentences;
}

/**
 * Tokenizes a string into normalized content words (excluding stopwords).
 * @param {string} text
 * @returns {string[]}
 */
export function tokenize(text) {
  if (!text || typeof text !== 'string') return [];
  const matches = text.toLowerCase().match(/[a-z0-9']+/g);
  if (!matches) return [];

  return matches
    .map((w) => w.replace(/^'+|'+$/g, ''))
    .filter((w) => w.length > 1 && !STOPWORDS.has(w) && !/^\d+$/.test(w));
}

/**
 * Builds TF-IDF vector representation for each sentence.
 * @param {string[][]} tokenizedSentences
 * @returns {{ vectors: Array<Map<string, number>>, idf: Map<string, number>, globalFreq: Map<string, number> }}
 */
function buildTfIdfVectors(tokenizedSentences) {
  const docCount = tokenizedSentences.length;
  const df = new Map();
  const globalFreq = new Map();

  for (const tokens of tokenizedSentences) {
    const seen = new Set();
    for (const token of tokens) {
      globalFreq.set(token, (globalFreq.get(token) || 0) + 1);
      if (!seen.has(token)) {
        seen.add(token);
        df.set(token, (df.get(token) || 0) + 1);
      }
    }
  }

  const idf = new Map();
  for (const [term, count] of df.entries()) {
    idf.set(term, Math.log((docCount + 1) / (count + 1)) + 1);
  }

  const vectors = tokenizedSentences.map((tokens) => {
    const vec = new Map();
    if (tokens.length === 0) return vec;

    const tf = new Map();
    for (const token of tokens) {
      tf.set(token, (tf.get(token) || 0) + 1);
    }
    for (const [term, count] of tf.entries()) {
      const normalizedTf = count / tokens.length;
      vec.set(term, normalizedTf * (idf.get(term) || 1));
    }
    return vec;
  });

  return { vectors, idf, globalFreq };
}

/**
 * Computes cosine similarity between two sparse term vectors.
 * @param {Map<string, number>} vecA
 * @param {Map<string, number>} vecB
 * @returns {number}
 */
function cosineSimilarity(vecA, vecB) {
  if (vecA.size === 0 || vecB.size === 0) return 0;

  let dot = 0;
  let normA = 0;
  let normB = 0;

  for (const [term, valA] of vecA.entries()) {
    normA += valA * valA;
    const valB = vecB.get(term);
    if (valB !== undefined) {
      dot += valA * valB;
    }
  }
  for (const valB of vecB.values()) {
    normB += valB * valB;
  }

  const denom = Math.sqrt(normA) * Math.sqrt(normB);
  return denom === 0 ? 0 : dot / denom;
}

/**
 * Runs TextRank power iteration over sentence similarity graph.
 * @param {Array<Map<string, number>>} vectors
 * @returns {number[]}
 */
function computeTextRank(vectors) {
  const n = vectors.length;
  if (n === 0) return [];
  if (n === 1) return [1];

  const simMatrix = Array.from({ length: n }, () => new Float64Array(n));
  const rowSums = new Float64Array(n);

  for (let i = 0; i < n; i++) {
    for (let j = i + 1; j < n; j++) {
      const sim = cosineSimilarity(vectors[i], vectors[j]);
      simMatrix[i][j] = sim;
      simMatrix[j][i] = sim;
      rowSums[i] += sim;
      rowSums[j] += sim;
    }
  }

  const damping = 0.85;
  let scores = new Float64Array(n).fill(1 / n);

  for (let iter = 0; iter < 30; iter++) {
    const next = new Float64Array(n);
    let maxDiff = 0;

    for (let i = 0; i < n; i++) {
      let sum = 0;
      for (let j = 0; j < n; j++) {
        if (i !== j && rowSums[j] > 0) {
          sum += (simMatrix[j][i] / rowSums[j]) * scores[j];
        }
      }
      next[i] = (1 - damping) / n + damping * sum;
      maxDiff = Math.max(maxDiff, Math.abs(next[i] - scores[i]));
    }

    scores = next;
    if (maxDiff < 1e-5) break;
  }

  const maxScore = Math.max(...scores, 1e-9);
  return Array.from(scores, (s) => s / maxScore);
}

/**
 * Extracts top keywords and meaningful two-word keyphrases.
 * @param {string} text
 * @param {Map<string, number>} globalFreq
 * @param {Map<string, number>} idf
 * @param {number} limit
 * @returns {Array<{ term: string, count: number, score: number }>}
 */
export function extractKeywords(text, globalFreq, idf, limit = 8) {
  const scored = [];
  for (const [term, count] of globalFreq.entries()) {
    if (term.length < 3) continue;
    const score = count * (idf.get(term) || 1);
    scored.push({ term, count, score });
  }
  scored.sort((a, b) => b.score - a.score || b.count - a.count);
  return scored.slice(0, limit);
}

/**
 * Counts total words in a string.
 * @param {string} text
 * @returns {number}
 */
export function countWords(text) {
  if (!text || typeof text !== 'string') return 0;
  const trimmed = text.trim();
  if (!trimmed) return 0;
  return trimmed.split(/\s+/).length;
}

/**
 * Computes reading time string from word count (200 WPM average).
 * @param {number} words
 * @returns {string}
 */
export function formatReadingTime(words) {
  if (words <= 0) return '0 sec';
  const seconds = Math.max(1, Math.round((words / 200) * 60));
  if (seconds < 60) return `${seconds} sec`;
  const mins = Math.floor(seconds / 60);
  const rem = seconds % 60;
  return rem > 0 ? `${mins} min ${rem} sec` : `${mins} min`;
}

/**
 * Determines target sentence count from ratio or explicit count.
 * @param {number} totalSentences
 * @param {{ ratio?: number, maxSentences?: number, mode?: string }} options
 * @returns {number}
 */
function resolveTargetCount(totalSentences, options) {
  if (totalSentences <= 1) return totalSentences;
  if (options.mode === 'tldr') {
    return Math.min(totalSentences, 2);
  }
  if (typeof options.maxSentences === 'number' && options.maxSentences > 0) {
    return Math.min(totalSentences, Math.max(1, Math.round(options.maxSentences)));
  }
  const ratio = typeof options.ratio === 'number' ? Math.min(0.85, Math.max(0.1, options.ratio)) : 0.3;
  return Math.min(totalSentences, Math.max(1, Math.round(totalSentences * ratio)));
}

/**
 * Summarizes the given text using hybrid TextRank + TF-IDF + Lead Bias + MMR.
 *
 * @param {string} text - Raw input text
 * @param {object} [options]
 * @param {'paragraph'|'bullets'|'tldr'} [options.mode='paragraph']
 * @param {number} [options.ratio=0.3] - Fraction of sentences to retain (0.1 to 0.85)
 * @param {number} [options.maxSentences] - Optional explicit sentence count override
 * @param {string} [options.focusKeywords=''] - Comma/space-separated focus topics
 * @returns {object} Summary result with formatted text, selected sentences, keywords, and stats
 */
export function summarizeText(text, options = {}) {
  const mode = options.mode || 'paragraph';
  const cleanText = typeof text === 'string' ? text.trim() : '';

  if (!cleanText) {
    return {
      summary: '',
      bullets: [],
      selectedIndices: [],
      sentences: [],
      keywords: [],
      stats: {
        originalWords: 0,
        summaryWords: 0,
        originalChars: 0,
        summaryChars: 0,
        originalSentences: 0,
        summarySentences: 0,
        compressionPercent: 0,
        originalReadingTime: '0 sec',
        summaryReadingTime: '0 sec'
      }
    };
  }

  const sentences = splitSentences(cleanText);
  const originalWords = countWords(cleanText);

  if (sentences.length === 0) {
    return {
      summary: cleanText,
      bullets: [cleanText],
      selectedIndices: [],
      sentences: [],
      keywords: [],
      stats: {
        originalWords,
        summaryWords: originalWords,
        originalChars: cleanText.length,
        summaryChars: cleanText.length,
        originalSentences: 1,
        summarySentences: 1,
        compressionPercent: 0,
        originalReadingTime: formatReadingTime(originalWords),
        summaryReadingTime: formatReadingTime(originalWords)
      }
    };
  }

  const tokenized = sentences.map((s) => tokenize(s.text));
  const { vectors, idf, globalFreq } = buildTfIdfVectors(tokenized);
  const textRankScores = computeTextRank(vectors);

  // Average TF-IDF salience per sentence
  const tfIdfScores = vectors.map((vec) => {
    if (vec.size === 0) return 0;
    let sum = 0;
    for (const val of vec.values()) sum += val;
    return sum / Math.sqrt(vec.size);
  });
  const maxTfIdf = Math.max(...tfIdfScores, 1e-9);

  // Optional query/focus keyword boost
  const focusTokens = new Set(tokenize(options.focusKeywords || ''));

  const combinedScores = sentences.map((sentence, idx) => {
    const tr = textRankScores[idx] || 0;
    const ti = (tfIdfScores[idx] || 0) / maxTfIdf;
    // Slight lead bias for opening thesis sentences
    const positionScore = idx === 0 ? 1.0 : 1 / (1 + idx * 0.15);

    let focusBoost = 0;
    if (focusTokens.size > 0) {
      const sentTokens = new Set(tokenized[idx]);
      let hits = 0;
      for (const ft of focusTokens) {
        if (sentTokens.has(ft)) hits++;
      }
      focusBoost = hits / focusTokens.size;
    }

    // Penalize very short fragment sentences (< 4 tokens) unless text is tiny
    const lengthPenalty = tokenized[idx].length < 3 && sentences.length > 3 ? 0.5 : 1.0;

    const baseScore = focusTokens.size > 0
      ? 0.4 * tr + 0.25 * ti + 0.1 * positionScore + 0.25 * focusBoost
      : 0.55 * tr + 0.3 * ti + 0.15 * positionScore;

    return baseScore * lengthPenalty;
  });

  const targetCount = resolveTargetCount(sentences.length, options);

  // MMR (Maximal Marginal Relevance) selection for diversity
  const lambda = 0.72;
  const selected = [];
  const remaining = new Set(sentences.map((_, i) => i));

  while (selected.length < targetCount && remaining.size > 0) {
    let bestIdx = -1;
    let bestMmr = -Infinity;

    for (const idx of remaining) {
      let maxSimToSelected = 0;
      for (const selIdx of selected) {
        const sim = cosineSimilarity(vectors[idx], vectors[selIdx]);
        if (sim > maxSimToSelected) maxSimToSelected = sim;
      }
      const mmr = lambda * combinedScores[idx] - (1 - lambda) * maxSimToSelected;
      if (mmr > bestMmr) {
        bestMmr = mmr;
        bestIdx = idx;
      }
    }

    if (bestIdx === -1) break;
    selected.push(bestIdx);
    remaining.delete(bestIdx);
  }

  // Narrative order for paragraph & TL;DR; importance order for bullets if desired (or narrative for coherence)
  const orderedIndices = mode === 'bullets'
    ? [...selected] // importance order highlights top takeaway first
    : [...selected].sort((a, b) => a - b);

  const selectedTexts = orderedIndices.map((idx) => sentences[idx].text);
  const summary = mode === 'bullets'
    ? selectedTexts.map((s) => `• ${s}`).join('\n')
    : selectedTexts.join(' ');

  const summaryWords = countWords(summary);
  const compressionPercent = originalWords > 0
    ? Math.max(0, Math.round((1 - summaryWords / originalWords) * 100))
    : 0;

  const keywords = extractKeywords(cleanText, globalFreq, idf, 8);

  return {
    summary,
    bullets: selectedTexts,
    selectedIndices: orderedIndices,
    sentences: sentences.map((s, idx) => ({
      ...s,
      score: Number(combinedScores[idx].toFixed(4)),
      selected: selected.includes(idx)
    })),
    keywords,
    stats: {
      originalWords,
      summaryWords,
      originalChars: cleanText.length,
      summaryChars: summary.length,
      originalSentences: sentences.length,
      summarySentences: orderedIndices.length,
      compressionPercent,
      originalReadingTime: formatReadingTime(originalWords),
      summaryReadingTime: formatReadingTime(summaryWords)
    }
  };
}
