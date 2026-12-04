(() => {
  'use strict';

  const STORAGE_KEY = 'tamly_quiz_state_v2';
  const LEGACY_KEY = 'tamly_quiz_state_v1';
  const ALL_QUESTIONS = Array.isArray(window.QUESTIONS) ? window.QUESTIONS : [];

  const CHUNKS = {
    all: [0, ALL_QUESTIONS.length],
    0: [0, 50],
    1: [50, 100],
    2: [100, 150],
    3: [150, ALL_QUESTIONS.length],
  };

  const LETTERS = ['A', 'B', 'C', 'D'];

  const createEmptySession = () => ({
    deckIds: [],
    deckIndex: 0,
    correct: 0,
    wrong: 0,
    streak: 0,
    bestStreak: 0,
  });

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
    completedIds: [],
    wrongIds: [],
    wrongCounts: {},
    bookmarkedIds: [],
    sessions: {
      all: createEmptySession(),
      wrong: createEmptySession(),
      bookmarked: createEmptySession(),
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
    savedIndicator: document.getElementById('savedIndicator'),
    doneTotalCount: document.getElementById('doneTotalCount'),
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

    summarySubtitle: document.getElementById('summarySubtitle'),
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
    remainingCount: document.getElementById('remainingCount'),
    btnShuffleRemaining: document.getElementById('btnShuffleRemaining'),
    btnResetAllProgress: document.getElementById('btnResetAllProgress'),
    btnClearWrong: document.getElementById('btnClearWrong'),

    searchInput: document.getElementById('searchInput'),
    btnClearSearch: document.getElementById('btnClearSearch'),
    filterChips: document.querySelectorAll('.filter-chip'),
    searchResults: document.getElementById('searchResults'),
  };

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (raw) {
        const parsed = JSON.parse(raw);
        return {
          ...structuredClone(defaultState),
          ...parsed,
          settings: { ...defaultState.settings, ...(parsed.settings || {}) },
          sessions: {
            all: { ...createEmptySession(), ...(parsed.sessions?.all || {}) },
            wrong: { ...createEmptySession(), ...(parsed.sessions?.wrong || {}) },
            bookmarked: { ...createEmptySession(), ...(parsed.sessions?.bookmarked || {}) },
          },
        };
      }

      // Migrate from v1 if present
      const legacyRaw = localStorage.getItem(LEGACY_KEY);
      if (legacyRaw) {
        const leg = JSON.parse(legacyRaw);
        const migrated = structuredClone(defaultState);
        migrated.mode = leg.mode || 'all';
        migrated.chunk = leg.chunk || 'all';
        migrated.theme = leg.theme || migrated.theme;
        migrated.settings = { ...migrated.settings, ...(leg.settings || {}) };
        migrated.wrongIds = Array.isArray(leg.wrongIds) ? leg.wrongIds : [];
        migrated.bookmarkedIds = Array.isArray(leg.bookmarkedIds) ? leg.bookmarkedIds : [];
        if (Array.isArray(leg.deckIds) && leg.deckIds.length > 0) {
          const idx = Number(leg.deckIndex) || 0;
          migrated.sessions[migrated.mode] = {
            deckIds: leg.deckIds,
            deckIndex: idx,
            correct: leg.stats?.correct || 0,
            wrong: leg.stats?.wrong || 0,
            streak: leg.stats?.streak || 0,
            bestStreak: leg.stats?.bestStreak || 0,
          };
          if (migrated.mode === 'all' && idx > 0) {
            const wrongSet = new Set(migrated.wrongIds);
            migrated.completedIds = leg.deckIds.slice(0, idx).filter((id) => !wrongSet.has(id));
          }
        }
        return migrated;
      }
    } catch {
      // Fallback to fresh state
    }
    return structuredClone(defaultState);
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // Ignore storage quota errors
    }
  }

  function getSession(mode = state.mode) {
    if (!state.sessions[mode]) {
      state.sessions[mode] = createEmptySession();
    }
    return state.sessions[mode];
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
    const validSet = new Set(ALL_QUESTIONS.map((q) => q.id));
    if (mode === 'wrong') {
      return state.wrongIds.filter((id) => validSet.has(id));
    }
    if (mode === 'bookmarked') {
      return state.bookmarkedIds.filter((id) => validSet.has(id));
    }
    const [start, end] = CHUNKS[chunkKey] || CHUNKS.all;
    return ALL_QUESTIONS.slice(start, end).map((q) => q.id);
  }

  function getRemainingInPool(chunkKey = state.chunk) {
    const completedSet = new Set(state.completedIds);
    return getPoolIds('all', chunkKey).filter((id) => !completedSet.has(id));
  }

  function buildDeck(mode = state.mode, { onlyRemaining = false, resetStats = true } = {}) {
    clearTimeout(autoNextTimer);
    let ids = getPoolIds(mode, state.chunk);

    if (mode === 'all' && onlyRemaining) {
      const completedSet = new Set(state.completedIds);
      const undone = ids.filter((id) => !completedSet.has(id));
      if (undone.length > 0) {
        ids = undone;
      }
    }

    if (mode === 'wrong') {
      // Shuffle first, then prioritize questions missed more often
      ids = shuffleArray(ids);
      if (state.settings.shuffleQuestions) {
        ids.sort((a, b) => (state.wrongCounts[b] || 1) - (state.wrongCounts[a] || 1));
      }
    } else if (state.settings.shuffleQuestions) {
      ids = shuffleArray(ids);
    }

    const prev = getSession(mode);
    state.sessions[mode] = {
      deckIds: ids,
      deckIndex: 0,
      correct: resetStats ? 0 : prev.correct,
      wrong: resetStats ? 0 : prev.wrong,
      streak: resetStats ? 0 : prev.streak,
      bestStreak: resetStats ? 0 : prev.bestStreak,
    };
    saveState();
  }

  function getQuestionById(id) {
    return ALL_QUESTIONS.find((q) => q.id === id);
  }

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
        osc.frequency.setValueAtTime(587.33, now);
        osc.frequency.exponentialRampToValueAtTime(880, now + 0.09);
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
    const sess = getSession();
    const poolIds = getPoolIds(state.mode, state.chunk);
    const totalPool = poolIds.length;
    const remainingAll = getRemainingInPool('all').length;
    const doneAll = ALL_QUESTIONS.length - remainingAll;

    el.badgeAll.textContent = remainingAll > 0 && remainingAll < ALL_QUESTIONS.length ? remainingAll : ALL_QUESTIONS.length;
    el.badgeWrong.textContent = state.wrongIds.length;
    el.badgeWrong.classList.toggle('hidden', state.wrongIds.length === 0);
    el.badgeSaved.textContent = state.bookmarkedIds.length;
    el.doneTotalCount.textContent = `${doneAll}/${ALL_QUESTIONS.length}`;

    if (el.remainingCount) {
      el.remainingCount.textContent = getRemainingInPool(state.chunk).length;
    }

    let sub = '';
    if (state.mode === 'all') {
      const chunkText = state.chunk === 'all' ? `Tất cả ${totalPool} câu` : `Phần ${Number(state.chunk) + 1} (${totalPool} câu)`;
      sub = `${chunkText} • ${state.settings.shuffleQuestions ? 'Đảo ngẫu nhiên' : 'Theo thứ tự'}`;
    } else if (state.mode === 'wrong') {
      sub = `Ôn câu hay sai (${state.wrongIds.length} câu cần ôn)`;
    } else {
      sub = `Câu đã đánh dấu (${state.bookmarkedIds.length} câu)`;
    }
    el.modeSubtitle.textContent = sub;

    el.navTabs.forEach((tab) => {
      tab.classList.toggle('active', tab.dataset.mode === state.mode);
    });

    el.statStreak.textContent = sess.streak;
    el.statCorrect.textContent = sess.correct;
    el.statWrong.textContent = sess.wrong;

    const currentQId = sess.deckIds[sess.deckIndex];
    if (currentQId !== undefined) {
      const isSaved = state.bookmarkedIds.includes(currentQId);
      el.btnBookmark.classList.toggle('active', isSaved);
      el.starOutline.classList.toggle('hidden', isSaved);
      el.starFilled.classList.toggle('hidden', !isSaved);
    }
  }

  function renderCurrentView() {
    const sess = getSession();
    const poolCount = getPoolIds(state.mode, state.chunk).length;

    if (sess.deckIds.length === 0 && poolCount === 0) {
      updateHeaderAndBadges();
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

    if (sess.deckIds.length === 0) {
      buildDeck(state.mode, { onlyRemaining: state.mode === 'all', resetStats: false });
    }

    updateHeaderAndBadges();

    const activeSess = getSession();
    if (activeSess.deckIndex >= activeSess.deckIds.length) {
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

    const sess = getSession();
    const total = sess.deckIds.length;
    const idx = sess.deckIndex;
    const q = getQuestionById(sess.deckIds[idx]);
    if (!q) return;

    el.progressCount.textContent = `${idx + 1} / ${total}`;
    el.progressFill.style.width = `${Math.round(((idx + 1) / total) * 100)}%`;

    el.questionLabel.textContent = q.label;
    const missCount = state.wrongCounts[q.id] || 0;
    const isInWrongQueue = state.wrongIds.includes(q.id);
    if (isInWrongQueue || missCount > 0) {
      el.questionStatusTag.textContent = missCount > 1 ? `Hay sai (${missCount} lần)` : 'Hay sai';
      el.questionStatusTag.classList.remove('hidden');
    } else {
      el.questionStatusTag.classList.add('hidden');
    }

    const isSaved = state.bookmarkedIds.includes(q.id);
    el.btnBookmark.classList.toggle('active', isSaved);
    el.starOutline.classList.toggle('hidden', isSaved);
    el.starFilled.classList.toggle('hidden', !isSaved);

    el.questionCard.style.animation = 'none';
    void el.questionCard.offsetWidth;
    el.questionCard.style.animation = '';

    el.questionText.textContent = q.question;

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
    const sess = getSession();
    const q = getQuestionById(sess.deckIds[sess.deckIndex]);
    if (!opt || !q) return;

    const allButtons = Array.from(el.optionsList.querySelectorAll('.option-btn'));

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

      sess.correct += 1;
      sess.streak += 1;
      if (sess.streak > sess.bestStreak) {
        sess.bestStreak = sess.streak;
      }

      // Mark question as completed & saved in browser
      if (!state.completedIds.includes(q.id)) {
        state.completedIds.push(q.id);
      }

      // In wrong-review mode, answering right clears it from active wrong queue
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

      sess.wrong += 1;
      sess.streak = 0;
      state.wrongCounts[q.id] = (state.wrongCounts[q.id] || 0) + 1;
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
    const sess = getSession();
    sess.deckIndex += 1;
    saveState();
    renderCurrentView();
  }

  function showSummary() {
    const sess = getSession();
    el.quizCardView.classList.add('hidden');
    el.emptyStateView.classList.add('hidden');
    el.summaryView.classList.remove('hidden');

    const totalAttempts = sess.correct + sess.wrong;
    const accuracy = totalAttempts > 0 ? Math.round((sess.correct / totalAttempts) * 100) : 100;

    el.progressCount.textContent = `${sess.deckIds.length} / ${sess.deckIds.length}`;
    el.progressFill.style.width = '100%';

    if (state.mode === 'all') {
      const rem = getRemainingInPool(state.chunk).length;
      el.summarySubtitle.textContent = rem === 0
        ? 'Xuất sắc! Bạn đã hoàn thành toàn bộ câu hỏi trong phần này.'
        : `Bạn đã đi qua ${sess.deckIds.length} câu, còn ${rem} câu chưa trả lời đúng.`;
      el.btnRestartRound.textContent = rem === 0
        ? 'Làm vòng mới (Đảo lại tất cả)'
        : `Ôn tiếp ${rem} câu chưa xong`;
    } else if (state.mode === 'wrong') {
      el.summarySubtitle.textContent = state.wrongIds.length === 0
        ? 'Bạn đã ôn thuộc hết các câu hay sai!'
        : `Vẫn còn ${state.wrongIds.length} câu trong danh sách hay sai.`;
      el.btnRestartRound.textContent = 'Ôn lại câu hay sai';
    } else {
      el.summarySubtitle.textContent = 'Bạn đã hoàn thành các câu đã đánh dấu.';
      el.btnRestartRound.textContent = 'Ôn lại các câu đã lưu';
    }

    el.sumAccuracy.textContent = `${accuracy}%`;
    el.sumCorrect.textContent = sess.correct;
    el.sumBestStreak.textContent = sess.bestStreak;

    const hasWrong = state.wrongIds.length > 0;
    el.btnReviewWrong.classList.toggle('hidden', !hasWrong || state.mode === 'wrong');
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
    const sess = getSession();
    const q = getQuestionById(sess.deckIds[sess.deckIndex]);
    if (!q) return;
    const exists = state.bookmarkedIds.includes(q.id);
    if (exists) {
      state.bookmarkedIds = state.bookmarkedIds.filter((id) => id !== q.id);
    } else {
      state.bookmarkedIds.push(q.id);
    }
    saveState();
    triggerVibrate(10);
    updateHeaderAndBadges();
  }

  function switchMode(newMode) {
    clearTimeout(autoNextTimer);
    state.mode = newMode;
    const sess = getSession(newMode);

    if (newMode === 'wrong') {
      // If wrong session has finished or wrongIds changed from outside (e.g. missed new Qs in 'all'), rebuild
      const sessSet = new Set(sess.deckIds);
      const hasNewWrong = state.wrongIds.some((id) => !sessSet.has(id));
      const allDone = sess.deckIndex >= sess.deckIds.length;
      if (sess.deckIds.length === 0 || allDone || hasNewWrong) {
        buildDeck('wrong', { resetStats: true });
      }
    } else if (newMode === 'bookmarked') {
      const validSet = new Set(state.bookmarkedIds);
      sess.deckIds = sess.deckIds.filter((id) => validSet.has(id));
      const sessSet = new Set(sess.deckIds);
      const hasNewSaved = state.bookmarkedIds.some((id) => !sessSet.has(id));
      if (sess.deckIds.length === 0 || sess.deckIndex >= sess.deckIds.length || hasNewSaved) {
        buildDeck('bookmarked', { resetStats: true });
      }
    } else {
      // 'all' mode: resume exact saved position unless empty
      if (sess.deckIds.length === 0) {
        buildDeck('all', { onlyRemaining: true, resetStats: false });
      }
    }

    saveState();
    renderCurrentView();
  }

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
    if (el.remainingCount) {
      el.remainingCount.textContent = getRemainingInPool(state.chunk).length;
    }
  }

  function openModal(modal) {
    modal.classList.remove('hidden');
  }

  function closeModal(modal) {
    modal.classList.add('hidden');
  }

  function renderSearchResults() {
    const query = normalizeVi(el.searchInput.value);
    el.btnClearSearch.classList.toggle('hidden', el.searchInput.value.length === 0);

    const completedSet = new Set(state.completedIds);
    const wrongSet = new Set(state.wrongIds);
    const savedSet = new Set(state.bookmarkedIds);

    let items = ALL_QUESTIONS;
    if (searchFilter === 'todo') {
      items = items.filter((q) => !completedSet.has(q.id));
    } else if (searchFilter === 'done') {
      items = items.filter((q) => completedSet.has(q.id));
    } else if (searchFilter === 'wrong') {
      items = items.filter((q) => wrongSet.has(q.id));
    } else if (searchFilter === 'bookmarked') {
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
      const isSaved = savedSet.has(q.id);
      const isDone = completedSet.has(q.id);
      const missCount = state.wrongCounts[q.id] || 0;

      const pillsHtml = [
        isDone ? `<span class="dict-pill done">✓ Đã xong</span>` : '',
        missCount > 0 ? `<span class="dict-pill wrong">Sai ${missCount} lần</span>` : '',
      ].join('');

      card.innerHTML = `
        <div class="dict-head">
          <div class="dict-meta">
            <span class="dict-label">${q.label}</span>
            ${pillsHtml}
          </div>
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
      if (state.mode === 'all') {
        const rem = getRemainingInPool(state.chunk).length;
        if (rem === 0) {
          const poolSet = new Set(getPoolIds('all', state.chunk));
          state.completedIds = state.completedIds.filter((id) => !poolSet.has(id));
        }
        buildDeck('all', { onlyRemaining: rem > 0, resetStats: true });
      } else {
        buildDeck(state.mode, { resetStats: true });
      }
      renderCurrentView();
    });

    el.navTabs.forEach((tab) => {
      tab.addEventListener('click', () => {
        switchMode(tab.dataset.mode);
      });
    });

    el.optShuffleQ.addEventListener('change', (e) => {
      state.settings.shuffleQuestions = e.target.checked;
      saveState();
      buildDeck(state.mode, { onlyRemaining: state.mode === 'all', resetStats: false });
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
        buildDeck('all', { onlyRemaining: true, resetStats: false });
        syncSettingsUI();
        renderCurrentView();
        closeModal(el.settingsModal);
      });
    });

    el.btnShuffleRemaining.addEventListener('click', () => {
      state.mode = 'all';
      const rem = getRemainingInPool(state.chunk).length;
      if (rem === 0) {
        const poolSet = new Set(getPoolIds('all', state.chunk));
        state.completedIds = state.completedIds.filter((id) => !poolSet.has(id));
      }
      buildDeck('all', { onlyRemaining: rem > 0, resetStats: false });
      renderCurrentView();
      closeModal(el.settingsModal);
    });

    el.btnResetAllProgress.addEventListener('click', () => {
      const poolSet = new Set(getPoolIds('all', state.chunk));
      state.completedIds = state.completedIds.filter((id) => !poolSet.has(id));
      state.mode = 'all';
      buildDeck('all', { onlyRemaining: false, resetStats: true });
      renderCurrentView();
      closeModal(el.settingsModal);
    });

    el.btnClearWrong.addEventListener('click', () => {
      state.wrongIds = [];
      state.wrongCounts = {};
      state.sessions.wrong = createEmptySession();
      saveState();
      renderCurrentView();
      closeModal(el.settingsModal);
    });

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

  if ('serviceWorker' in navigator && location.protocol.startsWith('http')) {
    navigator.serviceWorker.register('./sw.js').catch(() => {});
  }

  applyTheme();
  const initialSess = getSession(state.mode);
  if (!initialSess.deckIds || initialSess.deckIds.length === 0) {
    buildDeck(state.mode, { onlyRemaining: state.mode === 'all', resetStats: true });
  }
  bindEvents();
  renderCurrentView();
})();
