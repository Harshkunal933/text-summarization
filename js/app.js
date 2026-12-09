import { summarizeText, countWords, formatReadingTime } from './summarizer.js';

const SAMPLES = {
  ai: `Artificial intelligence has moved from experimental research labs into everyday knowledge work over the past three years. Teams now use language models to draft documentation, triage support tickets, and synthesize lengthy technical reports in seconds. However, adoption studies consistently show that the biggest productivity gains come not from full automation, but from human-in-the-loop workflows where people verify facts and steer tone. Organizations that invest in clear evaluation metrics and domain-specific guardrails outperform peers who deploy generic chat interfaces without training. Meanwhile, privacy and data residency remain top concerns for healthcare, finance, and legal departments handling sensitive records. Local and hybrid inference architectures are emerging as a practical middle ground, allowing sensitive preprocessing and summarization to happen on-device while reserving cloud calls for complex reasoning.`,

  climate: `Global solar and battery storage installations reached record highs last year as manufacturing costs continued their decade-long decline. Utility-scale solar paired with four-hour lithium iron phosphate batteries now undercuts new coal and gas peaker plants in most sunny regions. Grid operators still face significant bottlenecks, particularly in high-voltage transmission permitting and interconnection queues that delay clean projects by several years. Modernizing grid software with dynamic line ratings and automated congestion forecasting can unlock up to twenty percent more capacity on existing lines without waiting for new towers. Policymakers are increasingly pairing clean energy subsidies with permitting reform so physical infrastructure keeps pace with generation growth.`,

  meeting: `Product sync opened with a review of Q3 onboarding drop-off rates across mobile and desktop signups. Sarah reported that email verification delays accounted for 38 percent of abandoned sessions on mobile Safari. The backend team proposed switching to magic-link fallback with a 60-second resend timer, targeted for release next Tuesday. David raised concerns about latency spikes on the search endpoint during Monday morning traffic peaks. Profiling showed missing composite indexes on the workspace_id and updated_at columns, which DevOps will migrate during Thursday's maintenance window. Finally, the team agreed to freeze new feature flags on Friday to focus on accessibility audits and keyboard navigation fixes ahead of the enterprise pilot.`
};

const STORAGE_KEYS = {
  theme: 'distill_theme',
  history: 'distill_history'
};

const state = {
  mode: 'paragraph',
  ratio: 0.3,
  lastResult: null,
  history: loadHistory()
};

// DOM references
const sourceTextarea = document.getElementById('source-textarea');
const sourceStats = document.getElementById('source-stats');
const outputStats = document.getElementById('output-stats');
const summaryOutput = document.getElementById('summary-output');
const compressionPill = document.getElementById('compression-pill');
const keywordsSection = document.getElementById('keywords-section');
const keywordsList = document.getElementById('keywords-list');
const ratioSlider = document.getElementById('ratio-slider');
const ratioValue = document.getElementById('ratio-value');
const focusInput = document.getElementById('focus-input');
const autoCheckbox = document.getElementById('auto-summarize-checkbox');
const summarizeBtn = document.getElementById('summarize-btn');
const clearBtn = document.getElementById('clear-btn');
const copyBtn = document.getElementById('copy-btn');
const downloadBtn = document.getElementById('download-btn');
const fileUpload = document.getElementById('file-upload');
const statusMessage = document.getElementById('status-message');
const tabEdit = document.getElementById('tab-edit');
const tabHighlight = document.getElementById('tab-highlight');
const editorWrap = document.getElementById('source-editor-wrap');
const highlightWrap = document.getElementById('source-highlight-wrap');
const highlightView = document.getElementById('source-highlight-view');
const themeToggleBtn = document.getElementById('theme-toggle-btn');
const themeIcon = document.getElementById('theme-icon');
const themeLabel = document.getElementById('theme-label');
const historyToggleBtn = document.getElementById('history-toggle-btn');
const historyPanel = document.getElementById('history-panel');
const historyList = document.getElementById('history-list');
const historyCountBadge = document.getElementById('history-count-badge');
const clearHistoryBtn = document.getElementById('clear-history-btn');

let debounceTimer = null;
let statusTimer = null;

function loadHistory() {
  try {
    const raw = localStorage.getItem(STORAGE_KEYS.history);
    return raw ? JSON.parse(raw) : [];
  } catch {
    return [];
  }
}

function saveHistory(items) {
  state.history = items.slice(0, 12);
  try {
    localStorage.setItem(STORAGE_KEYS.history, JSON.stringify(state.history));
  } catch {
    // Ignore storage quota errors
  }
  renderHistory();
}

function showStatus(msg) {
  statusMessage.textContent = msg;
  clearTimeout(statusTimer);
  statusTimer = setTimeout(() => {
    statusMessage.textContent = '';
  }, 2600);
}

function updateSourceStats() {
  const text = sourceTextarea.value;
  const words = countWords(text);
  const sentenceEstimate = text.trim()
    ? text.trim().split(/[.!?]+(?:\s|$)/).filter(Boolean).length
    : 0;
  sourceStats.innerHTML = `
    <span>${words} words</span>
    <span>${sentenceEstimate} sentences</span>
    <span>${formatReadingTime(words)} read</span>
  `;
}

function renderSummary(result) {
  state.lastResult = result;
  const hasSummary = result.summary.trim().length > 0;

  copyBtn.disabled = !hasSummary;
  downloadBtn.disabled = !hasSummary;

  if (!hasSummary) {
    summaryOutput.innerHTML = '<p class="empty-hint">Your summary will appear here. Paste text on the left or choose a sample to get started.</p>';
    compressionPill.classList.add('hidden');
    keywordsSection.classList.add('hidden');
    outputStats.innerHTML = '<span>0 words</span><span>0 sentences</span><span>0 sec read</span>';
    highlightView.innerHTML = '<p class="empty-hint">Summarize your text to see which sentences were selected in context.</p>';
    return;
  }

  if (state.mode === 'bullets') {
    const ul = document.createElement('ul');
    for (const bullet of result.bullets) {
      const li = document.createElement('li');
      li.textContent = bullet;
      ul.appendChild(li);
    }
    summaryOutput.replaceChildren(ul);
  } else {
    const p = document.createElement('p');
    p.textContent = result.summary;
    summaryOutput.replaceChildren(p);
  }

  compressionPill.textContent = `${result.stats.compressionPercent}% shorter`;
  compressionPill.classList.remove('hidden');

  outputStats.innerHTML = `
    <span>${result.stats.summaryWords} words</span>
    <span>${result.stats.summarySentences} sentences</span>
    <span>${result.stats.summaryReadingTime} read</span>
  `;

  renderKeywords(result.keywords);
  renderSourceHighlights(sourceTextarea.value, result.sentences);
}

function renderKeywords(keywords) {
  if (!keywords || keywords.length === 0) {
    keywordsSection.classList.add('hidden');
    return;
  }

  const activeFocus = new Set(
    focusInput.value
      .toLowerCase()
      .split(/[\s,]+/)
      .filter(Boolean)
  );

  keywordsList.replaceChildren();
  for (const kw of keywords) {
    const btn = document.createElement('button');
    btn.type = 'button';
    btn.className = `keyword-pill${activeFocus.has(kw.term) ? ' active' : ''}`;
    btn.textContent = `${kw.term} (${kw.count})`;
    btn.addEventListener('click', () => {
      toggleFocusKeyword(kw.term);
    });
    keywordsList.appendChild(btn);
  }
  keywordsSection.classList.remove('hidden');
}

function toggleFocusKeyword(term) {
  const current = focusInput.value
    .split(/[\s,]+/)
    .map((s) => s.trim())
    .filter(Boolean);
  const idx = current.findIndex((t) => t.toLowerCase() === term.toLowerCase());
  if (idx >= 0) {
    current.splice(idx, 1);
  } else {
    current.push(term);
  }
  focusInput.value = current.join(', ');
  runSummarization({ saveToHistory: false });
}

function renderSourceHighlights(rawText, sentences) {
  if (!sentences || sentences.length === 0) {
    highlightView.innerHTML = '<p class="empty-hint">No sentences available to highlight.</p>';
    return;
  }

  const fragment = document.createDocumentFragment();
  let cursor = 0;

  for (const s of sentences) {
    if (s.start > cursor) {
      fragment.appendChild(document.createTextNode(rawText.slice(cursor, s.start)));
    }
    const span = document.createElement('span');
    span.className = s.selected ? 'hl-sentence' : 'dim-sentence';
    span.textContent = rawText.slice(s.start, s.end);
    if (s.selected) {
      span.title = `Selected (score ${s.score})`;
    }
    fragment.appendChild(span);
    cursor = s.end;
  }

  if (cursor < rawText.length) {
    fragment.appendChild(document.createTextNode(rawText.slice(cursor)));
  }

  highlightView.replaceChildren(fragment);
}

function runSummarization({ saveToHistory = false } = {}) {
  const text = sourceTextarea.value;
  updateSourceStats();

  const result = summarizeText(text, {
    mode: state.mode,
    ratio: state.ratio,
    focusKeywords: focusInput.value
  });

  renderSummary(result);

  if (saveToHistory && result.summary.trim()) {
    const entry = {
      id: Date.now(),
      timestamp: new Date().toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }),
      mode: state.mode,
      compression: result.stats.compressionPercent,
      source: text,
      summary: result.summary
    };
    const deduped = state.history.filter((h) => h.summary !== entry.summary);
    saveHistory([entry, ...deduped]);
    showStatus('Summary updated');
  }
}

function scheduleAutoSummarize() {
  updateSourceStats();
  if (!autoCheckbox.checked) return;
  clearTimeout(debounceTimer);
  debounceTimer = setTimeout(() => {
    runSummarization({ saveToHistory: false });
  }, 220);
}

function setSourceTab(tab) {
  const isEdit = tab === 'edit';
  tabEdit.classList.toggle('active', isEdit);
  tabEdit.setAttribute('aria-selected', String(isEdit));
  tabHighlight.classList.toggle('active', !isEdit);
  tabHighlight.setAttribute('aria-selected', String(!isEdit));
  editorWrap.classList.toggle('hidden', !isEdit);
  highlightWrap.classList.toggle('hidden', isEdit);
}

function renderHistory() {
  historyCountBadge.textContent = String(state.history.length);
  if (state.history.length === 0) {
    historyList.innerHTML = '<p class="empty-hint">No saved summaries yet. Click Summarize to save entries here.</p>';
    return;
  }

  historyList.replaceChildren();
  for (const item of state.history) {
    const card = document.createElement('div');
    card.className = 'history-card';

    const meta = document.createElement('div');
    meta.className = 'history-meta';
    meta.textContent = `${item.mode.toUpperCase()} • ${item.compression}% shorter • ${item.timestamp}`;

    const preview = document.createElement('p');
    preview.className = 'history-preview';
    preview.textContent = item.summary;

    const restoreBtn = document.createElement('button');
    restoreBtn.type = 'button';
    restoreBtn.className = 'btn btn-small btn-ghost';
    restoreBtn.textContent = 'Restore';
    restoreBtn.addEventListener('click', () => {
      sourceTextarea.value = item.source;
      setMode(item.mode, false);
      runSummarization({ saveToHistory: false });
      showStatus('Restored from history');
    });

    card.append(meta, preview, restoreBtn);
    historyList.appendChild(card);
  }
}

function setMode(mode, shouldRun = true) {
  state.mode = mode;
  document.querySelectorAll('.segment-btn').forEach((btn) => {
    const active = btn.dataset.mode === mode;
    btn.classList.toggle('active', active);
    btn.setAttribute('aria-checked', String(active));
  });
  if (shouldRun) {
    runSummarization({ saveToHistory: false });
  }
}

function applyTheme(theme) {
  document.documentElement.setAttribute('data-theme', theme);
  themeIcon.textContent = theme === 'dark' ? '☀️' : '🌙';
  themeLabel.textContent = theme === 'dark' ? 'Light' : 'Dark';
  try {
    localStorage.setItem(STORAGE_KEYS.theme, theme);
  } catch {
    // Ignore storage error
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(STORAGE_KEYS.theme);
  } catch {
    saved = null;
  }
  const prefersDark = window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches;
  applyTheme(saved || (prefersDark ? 'dark' : 'light'));
}

// Event Listeners
document.querySelectorAll('.segment-btn').forEach((btn) => {
  btn.addEventListener('click', () => setMode(btn.dataset.mode));
});

ratioSlider.addEventListener('input', () => {
  const pct = Number(ratioSlider.value);
  state.ratio = pct / 100;
  ratioValue.textContent = `${pct}%`;
  ratioSlider.setAttribute('aria-valuetext', `${pct} percent of original sentences`);
  scheduleAutoSummarize();
});

focusInput.addEventListener('input', scheduleAutoSummarize);
sourceTextarea.addEventListener('input', scheduleAutoSummarize);

sourceTextarea.addEventListener('keydown', (e) => {
  if ((e.ctrlKey || e.metaKey) && e.key === 'Enter') {
    e.preventDefault();
    runSummarization({ saveToHistory: true });
  }
});

summarizeBtn.addEventListener('click', () => {
  runSummarization({ saveToHistory: true });
});

clearBtn.addEventListener('click', () => {
  sourceTextarea.value = '';
  focusInput.value = '';
  setSourceTab('edit');
  runSummarization({ saveToHistory: false });
  sourceTextarea.focus();
  showStatus('Cleared');
});

copyBtn.addEventListener('click', async () => {
  if (!state.lastResult?.summary) return;
  try {
    await navigator.clipboard.writeText(state.lastResult.summary);
    showStatus('Copied to clipboard');
  } catch {
    showStatus('Clipboard permission denied');
  }
});

downloadBtn.addEventListener('click', () => {
  if (!state.lastResult?.summary) return;
  const md = [
    '# Summary',
    '',
    state.lastResult.summary,
    '',
    '## Metrics',
    `- Original: ${state.lastResult.stats.originalWords} words (${state.lastResult.stats.originalReadingTime})`,
    `- Summary: ${state.lastResult.stats.summaryWords} words (${state.lastResult.stats.summaryReadingTime})`,
    `- Reduction: ${state.lastResult.stats.compressionPercent}%`
  ].join('\n');

  const blob = new Blob([md], { type: 'text/markdown;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = 'summary.md';
  a.click();
  URL.revokeObjectURL(url);
  showStatus('Exported summary.md');
});

document.querySelectorAll('.chip-btn').forEach((btn) => {
  btn.addEventListener('click', () => {
    const key = btn.dataset.sample;
    if (SAMPLES[key]) {
      sourceTextarea.value = SAMPLES[key];
      setSourceTab('edit');
      runSummarization({ saveToHistory: true });
    }
  });
});

fileUpload.addEventListener('change', async (e) => {
  const file = e.target.files?.[0];
  if (!file) return;
  const text = await file.text();
  sourceTextarea.value = text;
  setSourceTab('edit');
  runSummarization({ saveToHistory: true });
  showStatus(`Loaded ${file.name}`);
  fileUpload.value = '';
});

const fileLabel = document.querySelector('.file-label');
fileLabel.addEventListener('keydown', (e) => {
  if (e.key === 'Enter' || e.key === ' ') {
    e.preventDefault();
    fileUpload.click();
  }
});

// Drag and drop .txt/.md support on source pane
const sourcePane = sourceTextarea.closest('.pane');
sourcePane.addEventListener('dragover', (e) => {
  e.preventDefault();
  sourcePane.classList.add('drag-over');
});
sourcePane.addEventListener('dragleave', () => {
  sourcePane.classList.remove('drag-over');
});
sourcePane.addEventListener('drop', async (e) => {
  e.preventDefault();
  sourcePane.classList.remove('drag-over');
  const file = e.dataTransfer?.files?.[0];
  if (!file) return;
  const text = await file.text();
  sourceTextarea.value = text;
  setSourceTab('edit');
  runSummarization({ saveToHistory: true });
  showStatus(`Loaded ${file.name}`);
});

tabEdit.addEventListener('click', () => setSourceTab('edit'));
tabHighlight.addEventListener('click', () => setSourceTab('highlight'));

themeToggleBtn.addEventListener('click', () => {
  const current = document.documentElement.getAttribute('data-theme');
  applyTheme(current === 'dark' ? 'light' : 'dark');
});

historyToggleBtn.addEventListener('click', () => {
  const isHidden = historyPanel.classList.toggle('hidden');
  historyToggleBtn.setAttribute('aria-expanded', String(!isHidden));
});

clearHistoryBtn.addEventListener('click', () => {
  saveHistory([]);
  showStatus('History cleared');
});

// Initialize
initTheme();
renderHistory();
updateSourceStats();
