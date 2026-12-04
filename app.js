(() => {
  'use strict';

  const STORAGE_KEY = 'tamly_quiz_state_v1';
  const ALL_QUESTIONS = Array.isArray(window.QUESTIONS) ? window.QUESTIONS : [];

  const CHUNKS = {
    all: [0, ALL_QUESTIONS.length],
    0: [0, 50],
    1: [50, 100],
    2: [100, 150],
    3: [150, ALL_QUESTIONS.length],
  };

  const LETTERS = ['A', 'B', 'C', 'D'];

  const defaultState = {
    mode: 'all', // 'all' | 'wrong' | 'bookmarked'
    chunk: 'all',
    theme: window.matchMedia && window.matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light',
    settings: {
      shuffleQuestions: true,
      shuffleOptions: true,
      autoNextOnCorrect: true,
      autoNextDelay: 450,
      sound: true,
      vibrate: true,
    },
    wrongIds: [],
    bookmarkedIds: [],
    deckIds: [],
    deckIndex: 0,
    stats: {
      correct: 0,
      wrong: 0,
      streak: 0,
      bestStreak: 0,
    },
  };

  let state = loadState();
  let currentShuffledOptions = [];
  let isCardLocked = false;
  let hasMissedCurrent = false;
  let autoNextTimer = null;
  let audioCtx = null;
  let searchFilter = 'all';

  // DOM refs
  const el = {
    modeSubtitle: document.getElementById('modeSubtitle'),
    btnTheme: document.getElementById('btnTheme'),
    iconSun: document.getElementById('iconSun'),
    iconMoon: document.getElementById('iconMoon'),
    btnSettings: document.getElementById('btnSettings'),

    progressCount: document.getElementById('progressCount'),
    progressFill: document.getElementById('progressFill'),
    statStreak: document.getElementById('statStreak'),
    statCorrect: document.getElementById('statCorrect'),
    statWrong: document.getElementById('statWrong'),

    quizCardView: document.getElementById('quizCardView'),
    emptyStateView: document.getElementById('emptyStateView'),
    summaryView: document.getElementById('summaryView'),

    questionCard: document.getElementById('questionCard'),
    questionLabel: document.getElementById('questionLabel'),
    questionStatusTag: document.getElementById('questionStatusTag'),
    questionText: document.getElementById('questionText'),
    optionsList: document.getElementById('optionsList'),

    btnPeek: document.getElementById('btnPeek'),
    btnBookmark: document.getElementById('btnBookmark'),
    starOutline: document.getElementById('starOutline'),
    starFilled: document.getElementById('starFilled'),

    feedbackBar: document.getElementById('feedbackBar'),
    feedbackIcon: document.getElementById('feedbackIcon'),
    feedbackText: document.getElementById('feedbackText'),
    btnNextQuestion: document.getElementById('btnNextQuestion'),

    emptyEmoji: document.getElementById('emptyEmoji'),
    emptyTitle: document.getElementById('emptyTitle'),
    emptyDesc: document.getElementById('emptyDesc'),
    btnBackAll: document.getElementById('btnBackAll'),

    sumAccuracy: document.getElementById('sumAccuracy'),
    sumCorrect: document.getElementById('sumCorrect'),
    sumBestStreak: document.getElementById('sumBestStreak'),
    sumWrongCount: document.getElementById('sumWrongCount'),
    btnReviewWrong: document.getElementById('btnReviewWrong'),
    btnRestartRound: document.getElementById('btnRestartRound'),

    navTabs: document.querySelectorAll('.nav-tab[data-mode]'),
    badgeAll: document.getElementById('badgeAll'),
    badgeWrong: document.getElementById('badgeWrong'),
    badgeSaved: document.getElementById('badgeSaved'),
    btnOpenSearch: document.getElementById('btnOpenSearch'),

    settingsModal: document.getElementById('settingsModal'),
    searchModal: document.getElementById('searchModal'),

    optShuffleQ: document.getElementById('optShuffleQ'),
    optShuffleA: document.getElementById('optShuffleA'),
    optAutoNext: document.getElementById('optAutoNext'),
    optDelay: document.getElementById('optDelay'),
    optSound: document.getElementById('optSound'),
    optVibrate: document.getElementById('optVibrate'),
    chunkBtns: document.querySelectorAll('.chunk-btn'),
    btnReshuffleNow: document.getElementById('btnReshuffleNow'),
    btnClearWrong: document.getElementById('btnClearWrong'),

    searchInput: document.getElementById('searchInput'),
    btnClearSearch: document.getElementById('btnClearSearch'),
    filterChips: document.querySelectorAll('.filter-chip'),
    searchResults: document.getElementById('searchResults'),
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return structuredClone(defaultState);
      const parsed = JSON.parse(raw);
      return {
        ...structuredClone(defaultState),
        ...parsed,
        settings: {
          ...defaultState.settings,
          ...(parsed.settings || {}),
        },
        stats: {
          ...defaultState.stats,
          ...(parsed.stats || {}),
        },
      };
    } catch {
      return structuredClone(defaultState);
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function shuffleArray(arr) {
    const copy = arr.slice();
    for (let i = copy.length - 1; i > 0; i--) {
      const j = Math.floor(Math.random() * (i + 1));
      [copy[i], copy[j]] = [copy[j], copy[i]];
    }
    return copy;
  }

  function normalizeVi(str) {
    return str
      .toLowerCase()
      .normalize('NFD')
      .replace(/[\u0300-\u036f]/g, '')
      .replace(/đ/g, 'd')
      .trim();
  }

  function getPoolIds(mode, chunkKey) {
    if (mode === 'wrong') {
      return state.wrongIds.filter((id) => ALL_QUESTIONS.some((q) => q.id === id));
    }
    if (mode === 'bookmarked') {
      return state.bookmarkedIds.filter((id) => ALL_QUESTIONS.some((q) => q.id === id));
    }
    const [start, end] = CHUNKS[chunkKey] || CHUNKS.all;
    return ALL_QUESTIONS.slice(start, end).map((q) => q.id);
  }

  function buildDeck(resetStats = false) {
    clearTimeout(autoNextTimer);
    let ids = getPoolIds(state.mode, state.chunk);
    if (state.settings.shuffleQuestions) {
      ids = shuffleArray(ids);
    }
    state.deckIds = ids;
    state.deckIndex = 0;
    if (resetStats) {
      state.stats = { correct: 0, wrong: 0, streak: 0, bestStreak: 0 };
    }
    saveState();
  }

  function getQuestionById(id) {
    return ALL_QUESTIONS.find((q) => q.id === id);
  }

  // Soft Web Audio feedback (safe for iOS Safari)
  function playTone(type) {
    if (!state.settings.sound) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();

      const now = audioCtx.currentTime;
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.connect(gain);
      gain.connect(audioCtx.destination);

      if (type === 'good') {
        osc.type = 'sine';
        osc.frequency.setValueAtTime(587.33, now); // D5
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.09); // A5
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.16);
        osc.start(now);
        osc.stop(now + 0.17);
      } else {
        osc.type = 'triangle';
        osc.frequency.setValueAtTime(220, now);
        osc.frequency.exponentialRampToValueAtTime(165, now + 0.12);
        gain.gain.setValueAtTime(0.08, now);
        gain.gain.exponentialRampToValueAtTime(0.001, now + 0.15);
        osc.start(now);
        osc.stop(now + 0.16);
      }
    } catch {
      // Ignore audio errors
    }
  }

  function triggerVibrate(ms) {
    if (!state.settings.vibrate) return;
    if (navigator.vibrate) {
      try {
        navigator.vibrate(ms);
      } catch {
        // Ignore
      }
    }
  }

  function applyTheme() {
    const isDark = state.theme === 'dark';
    document.documentElement.classList.toggle('dark', isDark);
    el.iconSun.classList.toggle('hidden', isDark);
    el.iconMoon.classList.toggle('hidden', !isDark);
  }

  function updateHeaderAndBadges() {
    const totalPool = getPoolIds(state.mode, state.chunk).length;
    el.badgeAll.textContent = ALL_QUESTIONS.length;
    el.badgeWrong.textContent = state.wrongIds.length;
    el.badgeWrong.classList.toggle('hidden', state.wrongIds.length === 0);
    el.badgeSaved.textContent = state.bookmarkedIds.length;

    let sub = '';
    if (state.mode === 'all') {
      const chunkText = state.chunk === 'all' ? `Tất cả ${totalPool} câu` : `Phần ${Number(state.chunk) + 1} (${totalPool} câu)`;
      sub = `${chunkText} • ${state.settings.shuffleQuestions ? 'Đảo ngẫu nhiên' : 'Theo thứ tự'}`;
    } else if (state.mode === 'wrong') {
      sub = `Ôn câu hay sai (${state.wrongIds.length} câu)`;
    } else {
      sub = `Câu đã đánh dấu (${state.bookmarkedIds.length} câu)`;
    }
    el.modeSubtitle.textContent = sub;

    el.navTabs.forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.mode === state.mode);
    });

    el.statStreak.textContent = state.stats.streak;
    el.statCorrect.textContent = state.stats.correct;
    el.statWrong.textContent = state.stats.wrong;

    const currentQ = state.deckIds[state.deckIndex];
    if (currentQ !== undefined) {
      const isSaved = state.bookmarkedIds.includes(currentQ);
      el.btnBookmark.classList.toggle('active', isSaved);
      el.starOutline.classList.toggle('hidden', isSaved);
      el.starFilled.classList.toggle('hidden', !isSaved);
    }
  }

  function renderCurrentView() {
    updateHeaderAndBadges();

    const poolCount = getPoolIds(state.mode, state.chunk).length;

    if (state.deckIds.length === 0 && poolCount === 0) {
      el.quizCardView.classList.add('hidden');
      el.summaryView.classList.add('hidden');
      el.emptyStateView.classList.remove('hidden');
      el.progressCount.textContent = '0 / 0';
      el.progressFill.style.width = '0%';

      if (state.mode === 'wrong') {
        el.emptyEmoji.textContent = '🌟';
        el.emptyTitle.textContent = 'Không có câu sai nào!';
        el.emptyDesc.textContent = 'Tuyệt vời! Bạn chưa làm sai câu nào hoặc đã ôn thuộc hết các câu sai.';
      } else {
        el.emptyEmoji.textContent = '⭐';
        el.emptyTitle.textContent = 'Chưa có câu nào được lưu';
        el.emptyDesc.textContent = 'Chạm vào biểu tượng ngôi sao ở góc trên câu hỏi để lưu lại những câu khó nhớ.';
      }
      saveState();
      return;
    }

    if (state.deckIds.length === 0) {
      buildDeck(false);
    }

    if (state.deckIndex >= state.deckIds.length) {
      showSummary();
      return;
    }

    el.emptyStateView.classList.add('hidden');
    el.summaryView.classList.add('hidden');
    el.quizCardView.classList.remove('hidden');

    renderQuestionCard();
  }

  function renderQuestionCard() {
    clearTimeout(autoNextTimer);
    isCardLocked = false;
    hasMissedCurrent = false;
    el.feedbackBar.classList.add('hidden');

    const total = state.deckIds.length;
    const idx = state.deckIndex;
    const q = getQuestionById(state.deckIds[idx]);
    if (!q) return;

    el.progressCount.textContent = `${idx + 1} / ${total}`;
    el.progressFill.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;

    el.questionLabel.textContent = q.label;
    const isWrongBefore = state.wrongIds.includes(q.id);
    el.questionStatusTag.classList.toggle('hidden', !isWrongBefore);

    const isSaved = state.bookmarkedIds.includes(q.id);
    el.btnBookmark.classList.toggle('active', isSaved);
    el.starOutline.classList.toggle('hidden', isSaved);
    el.starFilled.classList.toggle('hidden', !isSaved);

    // Re-trigger subtle enter animation
    el.questionCard.style.animation = 'none';
    void el.questionCard.offsetWidth;
    el.questionCard.style.animation = '';

    el.questionText.textContent = q.question;

    // Prepare options (with optional shuffling)
    let indexedOptions = q.options.map((text, originalIndex) => ({
      text,
      isCorrect: originalIndex === q.answerIndex,
    }));

    if (state.settings.shuffleOptions) {
      indexedOptions = shuffleArray(indexedOptions);
    }
    currentShuffledOptions = indexedOptions;

    el.optionsList.innerHTML = '';
    currentShuffledOptions.forEach((opt, visualIdx) => {
      const btn = document.createElement('button');
      btn.type = 'button';
      btn.className = 'option-btn';
      btn.dataset.index = String(visualIdx);
      btn.innerHTML = `
        <span class="option-letter">${LETTERS[visualIdx] || visualIdx + 1}</span>
        <span class="option-text"></span>
        <span class="option-status" aria-hidden="true"></span>
      `;
      btn.querySelector('.option-text').textContent = opt.text;
      btn.addEventListener('click', () => handleOptionTap(visualIdx, btn));
      el.optionsList.appendChild(btn);
    });
  }

  function handleOptionTap(visualIdx, btn) {
    if (isCardLocked) return;
    const opt = currentShuffledOptions[visualIdx];
    const q = getQuestionById(state.deckIds[state.deckIndex]);
    if (!opt || !q) return;

    const allButtons = Array.from(el.optionsList.querySelectorAll('.option-btn'));

    // If user already missed once and is now tapping the revealed green correct answer to advance
    if (hasMissedCurrent) {
      if (opt.isCorrect) {
        goToNextQuestion();
      }
      return;
    }

    if (opt.isCorrect) {
      isCardLocked = true;
      btn.classList.add('is-correct');
      btn.querySelector('.option-status').textContent = '✓';
      allButtons.forEach((b) => {
        if (b !== btn) b.classList.add('is-dimmed');
      });

      state.stats.correct += 1;
      state.stats.streak += 1;
      if (state.stats.streak > state.stats.bestStreak) {
        state.stats.bestStreak = state.stats.streak;
      }

      // If in "wrong" review mode and got it right first try, remove from wrongIds!
      if (state.mode === 'wrong') {
        state.wrongIds = state.wrongIds.filter((id) => id !== q.id);
      }

      saveState();
      updateHeaderAndBadges();
      playTone('good');
      triggerVibrate(14);

      if (state.settings.autoNextOnCorrect) {
        autoNextTimer = setTimeout(() => {
          goToNextQuestion();
        }, Number(state.settings.autoNextDelay) || 450);
      } else {
        el.feedbackIcon.textContent = '✓';
        el.feedbackText.textContent = 'Chính xác!';
        el.feedbackBar.classList.remove('hidden');
      }
    } else {
      // Wrong choice! Highlight tapped as wrong, reveal correct answer in green, pause for memorization
      hasMissedCurrent = true;
      btn.classList.add('is-wrong');
      btn.querySelector('.option-status').textContent = '✗';
      btn.disabled = true;

      currentShuffledOptions.forEach((o, i) => {
        const b = allButtons[i];
        if (o.isCorrect) {
          b.classList.add('is-correct');
          b.querySelector('.option-status').textContent = '✓';
        } else if (b !== btn) {
          b.classList.add('is-dimmed');
          b.disabled = true;
        }
      });

      state.stats.wrong += 1;
      state.stats.streak = 0;
      if (!state.wrongIds.includes(q.id)) {
        state.wrongIds.push(q.id);
      }
      saveState();
      updateHeaderAndBadges();
      playTone('bad');
      triggerVibrate([25, 40, 25]);

      el.feedbackIcon.textContent = '💡';
      el.feedbackText.textContent = 'Chạm đáp án đúng hoặc Tiếp tục';
      el.feedbackBar.classList.remove('hidden');
    }
  }

  function goToNextQuestion() {
    clearTimeout(autoNextTimer);
    state.deckIndex += 1;
    saveState();
    renderCurrentView();
  }

  function showSummary() {
    el.quizCardView.classList.add('hidden');
    el.emptyStateView.classList.add('hidden');
    el.summaryView.classList.remove('hidden');

    const totalAttempts = state.stats.correct + state.stats.wrong;
    const accuracy = totalAttempts > 0 ? Math.round((state.stats.correct / totalAttempts) * 100) : 100;

    el.progressCount.textContent = `${state.deckIds.length} / ${state.deckIds.length}`;
    el.progressFill.style.width = '100%';

    el.sumAccuracy.textContent = `${accuracy}%`;
    el.sumCorrect.textContent = state.stats.correct;
    el.sumBestStreak.textContent = state.stats.bestStreak;

    const hasWrong = state.wrongIds.length > 0;
    el.btnReviewWrong.classList.toggle('hidden', !hasWrong);
    el.sumWrongCount.textContent = state.wrongIds.length;
  }

  function handlePeek() {
    if (isCardLocked || hasMissedCurrent) return;
    const allButtons = Array.from(el.optionsList.querySelectorAll('.option-btn'));
    currentShuffledOptions.forEach((o, i) => {
      const b = allButtons[i];
      if (o.isCorrect) {
        b.classList.add('is-correct');
        b.querySelector('.option-status').textContent = '✓';
      }
    });
    el.feedbackIcon.textContent = '👁️';
    el.feedbackText.textContent = 'Đã hiện đáp án đúng';
    el.feedbackBar.classList.remove('hidden');
    hasMissedCurrent = true;
  }

  function toggleBookmarkCurrent() {
    const q = getQuestionById(state.deckIds[state.deckIndex]);
    if (!q) return;
    const exists = state.bookmarkedIds.includes(q.id);
    if (exists) {
      state.bookmarkedIds = state.bookmarkedIds.filter((id) => id !== q.id);
    } else {
      state.bookmarkedIds.push(q.id);
    }
    saveState();
    triggerVibrate(10);

    const isSaved = !exists;
    el.btnBookmark.classList.toggle('active', isSaved);
    el.starOutline.classList.toggle('hidden', isSaved);
    el.starFilled.classList.toggle('hidden', !isSaved);
    updateHeaderAndBadges();

    // If currently in bookmarked mode and unbookmarked, re-render if needed on next
  }

  function switchMode(newMode) {
    if (state.mode === newMode && newMode !== 'wrong') return;
    state.mode = newMode;
    buildDeck(true);
    renderCurrentView();
  }

  // Settings sync
  function syncSettingsUI() {
    el.optShuffleQ.checked = state.settings.shuffleQuestions;
    el.optShuffleA.checked = state.settings.shuffleOptions;
    el.optAutoNext.checked = state.settings.autoNextOnCorrect;
    el.optDelay.value = String(state.settings.autoNextDelay);
    el.optSound.checked = state.settings.sound;
    el.optVibrate.checked = state.settings.vibrate;
    el.chunkBtns.forEach((btn) => {
      btn.classList.toggle('active', btn.dataset.chunk === state.chunk);
    });
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  // Search / Dictionary rendering
  function renderSearchResults() {
    const query = normalizeVi(el.searchInput.value);
    el.btnClearSearch.classList.toggle('hidden', el.searchInput.value.length === 0);

    let items = ALL_QUESTIONS;
    if (searchFilter === 'wrong') {
      const wrongSet = new Set(state.wrongIds);
      items = items.filter((q) => wrongSet.has(q.id));
    } else if (searchFilter === 'bookmarked') {
      const savedSet = new Set(state.bookmarkedIds);
      items = items.filter((q) => savedSet.has(q.id));
    }

    if (query) {
      items = items.filter((q) => {
        const qNorm = normalizeVi(q.question + ' ' + q.label + ' ' + q.options[q.answerIndex]);
        return qNorm.includes(query);
      });
    }

    if (items.length === 0) {
      el.searchResults.innerHTML = `<div style="text-align:center;color:var(--text-muted);padding:32px 12px;font-size:0.9rem;">Không tìm thấy câu hỏi phù hợp.</div>`;
      return;
    }

    const frag = document.createDocumentFragment();
    items.forEach((q) => {
      const card = document.createElement('div');
      card.className = 'dict-item';
      const isSaved = state.bookmarkedIds.includes(q.id);
      card.innerHTML = `
        <div class="dict-head">
          <span class="dict-label">${q.label}</span>
          <button class="dict-star" type="button" aria-label="Lưu">${isSaved ? '⭐' : '☆'}</button>
        </div>
        <div class="dict-q"></div>
        <div class="dict-a"></div>
      `;
      card.querySelector('.dict-q').textContent = q.question;
      card.querySelector('.dict-a').textContent = `✓ ${q.options[q.answerIndex]}`;
      const starBtn = card.querySelector('.dict-star');
      starBtn.addEventListener('click', () => {
        const exists = state.bookmarkedIds.includes(q.id);
        if (exists) {
          state.bookmarkedIds = state.bookmarkedIds.filter((id) => id !== q.id);
        } else {
          state.bookmarkedIds.push(q.id);
        }
        saveState();
        starBtn.textContent = !exists ? '⭐' : '☆';
        updateHeaderAndBadges();
      });
      frag.appendChild(card);
    });

    el.searchResults.innerHTML = '';
    el.searchResults.appendChild(frag);
  }

  // Event Listeners
  function bindEvents() {
    el.btnTheme.addEventListener('click', () => {
      state.theme = state.theme === 'dark' ? 'light' : 'dark';
      saveState();
      applyTheme();
    });

    el.btnSettings.addEventListener('click', () => {
      syncSettingsUI();
      openModal(el.settingsModal);
    });

    el.btnOpenSearch.addEventListener('click', () => {
      openModal(el.searchModal);
      renderSearchResults();
    });

    document.querySelectorAll('[data-close]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const target = document.getElementById(btn.dataset.close);
        if (target) closeModal(target);
      });
    });

    [el.settingsModal, el.searchModal].forEach((backdrop) => {
      backdrop.addEventListener('click', (e) => {
        if (e.target === backdrop) closeModal(backdrop);
      });
    });

    el.btnPeek.addEventListener('click', handlePeek);
    el.btnBookmark.addEventListener('click', toggleBookmarkCurrent);
    el.btnNextQuestion.addEventListener('click', goToNextQuestion);

    el.btnBackAll.addEventListener('click', () => switchMode('all'));
    el.btnReviewWrong.addEventListener('click', () => switchMode('wrong'));
    el.btnRestartRound.addEventListener('click', () => {
      buildDeck(true);
      renderCurrentView();
    });

    el.navTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        switchMode(tab.dataset.mode);
      });
    });

    // Settings controls
    el.optShuffleQ.addEventListener('change', (e) => {
      state.settings.shuffleQuestions = e.target.checked;
      saveState();
      buildDeck(false);
      renderCurrentView();
    });

    el.optShuffleA.addEventListener('change', (e) => {
      state.settings.shuffleOptions = e.target.checked;
      saveState();
      renderCurrentView();
    });

    el.optAutoNext.addEventListener('change', (e) => {
      state.settings.autoNextOnCorrect = e.target.checked;
      saveState();
    });

    el.optDelay.addEventListener('change', (e) => {
      state.settings.autoNextDelay = Number(e.target.value);
      saveState();
    });

    el.optSound.addEventListener('change', (e) => {
      state.settings.sound = e.target.checked;
      saveState();
    });

    el.optVibrate.addEventListener('change', (e) => {
      state.settings.vibrate = e.target.checked;
      saveState();
    });

    el.chunkBtns.forEach((btn) => {
      btn.addEventListener('click', () => {
        state.chunk = btn.dataset.chunk;
        state.mode = 'all';
        syncSettingsUI();
        buildDeck(true);
        renderCurrentView();
        closeModal(el.settingsModal);
      });
    });

    el.btnReshuffleNow.addEventListener('click', () => {
      buildDeck(true);
      renderCurrentView();
      closeModal(el.settingsModal);
    });

    el.btnClearWrong.addEventListener('click', () => {
      state.wrongIds = [];
      saveState();
      if (state.mode === 'wrong') {
        buildDeck(true);
      }
      renderCurrentView();
      closeModal(el.settingsModal);
    });

    // Search
    el.searchInput.addEventListener('input', renderSearchResults);
    el.btnClearSearch.addEventListener('click', () => {
      el.searchInput.value = '';
      renderSearchResults();
      el.searchInput.focus();
    });

    el.filterChips.forEach((chip) => {
      chip.addEventListener('click', () => {
        searchFilter = chip.dataset.filter;
        el.filterChips.forEach((c) => c.classList.toggle('active', c === chip));
        renderSearchResults();
      });
    });
  }

  // Register Service Worker for offline PWA support
  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  // Init
  applyTheme();
  if (!state.deckIds || state.deckIds.length === 0) {
    buildDeck(true);
  }
  bindEvents();
  renderCurrentView();
})();
