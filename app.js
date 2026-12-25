/* SoloMind PWA — Luyện Tư Duy Phản Biện */
(() => {
  'use strict';

  const STORAGE_KEY = 'solomind_v1';

  const CATEGORIES = [
    { id: 'all', label: 'Tất cả' },
    { id: 'hieu-mo-hinh', label: 'Hiểu mô hình' },
    { id: 'to-chuc-van-hanh', label: 'Tổ chức vận hành' },
    { id: 'tao-gia-tri', label: 'Tạo & phân phối giá trị' },
    { id: 'cai-tien', label: 'Cải tiến có bằng chứng' },
    { id: 'unread', label: 'Chưa đọc' },
    { id: 'done', label: 'Đã đọc' }
  ];

  const CAT_ICONS = {
    'hieu-mo-hinh': '<svg viewBox="0 0 24 24"><polygon points="13 2 3 14 12 14 11 22 21 10 12 10 13 2"/></svg>',
    'to-chuc-van-hanh': '<svg viewBox="0 0 24 24"><path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z"/></svg>',
    'tao-gia-tri': '<svg viewBox="0 0 24 24"><circle cx="11" cy="11" r="8"/><path d="m21 21-4.3-4.3"/></svg>',
    'cai-tien': '<svg viewBox="0 0 24 24"><path d="M3 3v18h18"/><path d="m19 9-5 5-4-4-3 3"/></svg>'
  };

  let articles = [];
  let currentView = 'home';
  let readerReturnView = 'library';
  let activeReaderSlug = null;
  let activeChatArticleSlug = null;
  let libraryFilter = 'all';
  let libraryQuery = '';
  let practiceIndex = 0;
  let practiceTimerInterval = null;
  let practiceSeconds = 0;
  let recognition = null;
  let isRecording = false;
  let dotAnimId = null;
  let dotEnergy = 0.25;

  const defaultState = {
    userName: 'Bạn',
    readSlugs: [],
    activeDays: [],
    drillsCompleted: 0,
    provider: 'offline',
    apiKey: '',
    modelName: '',
    chatHistory: []
  };

  let state = loadState();

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...defaultState };
      return { ...defaultState, ...JSON.parse(raw) };
    } catch {
      return { ...defaultState };
    }
  }

  function saveState() {
    try {
      localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
    } catch {
      // ignore storage quota issues
    }
  }

  function todayStr() {
    const d = new Date();
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  function markTodayActive() {
    const t = todayStr();
    if (!state.activeDays.includes(t)) {
      state.activeDays.push(t);
      state.activeDays.sort();
      saveState();
    }
  }

  function calcStreaks() {
    const set = new Set(state.activeDays);
    const msDay = 86400000;
    const now = new Date();
    now.setHours(0, 0, 0, 0);

    let current = 0;
    let cursor = new Date(now);
    const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;

    if (!set.has(fmt(cursor))) {
      cursor = new Date(cursor.getTime() - msDay);
    }
    while (set.has(fmt(cursor))) {
      current++;
      cursor = new Date(cursor.getTime() - msDay);
    }

    let best = 0;
    let run = 0;
    let prevTime = null;
    for (const ds of [...state.activeDays].sort()) {
      const [y, m, d] = ds.split('-').map(Number);
      const t = new Date(y, m - 1, d).getTime();
      if (prevTime !== null && Math.round((t - prevTime) / msDay) === 1) {
        run++;
      } else {
        run = 1;
      }
      if (run > best) best = run;
      prevTime = t;
    }
    return { current, best };
  }

  function $(id) { return document.getElementById(id); }

  function showToast(msg) {
    const el = $('toast');
    el.textContent = msg;
    el.classList.add('is-shown');
    clearTimeout(showToast._t);
    showToast._t = setTimeout(() => el.classList.remove('is-shown'), 2400);
  }

  function escapeHtml(str) {
    return String(str || '')
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  /* ==================== NAVIGATION ==================== */
  function navigate(viewName) {
    window.scrollTo(0, 0);
    document.documentElement.scrollTop = 0;
    document.body.scrollTop = 0;
    const shell = $('appShell');
    if (shell) shell.scrollTop = 0;

    document.querySelectorAll('.view').forEach((v) => {
      const active = v.id === `view-${viewName}`;
      v.classList.toggle('is-active', active);
      v.setAttribute('aria-hidden', active ? 'false' : 'true');
      v.inert = !active;
    });
    currentView = viewName;

    if (viewName === 'practice') {
      startPracticeSession();
    } else {
      stopPracticeSession();
    }

    if (viewName === 'home') {
      renderHome();
    } else if (viewName === 'library') {
      renderLibrary();
    } else if (viewName === 'chat') {
      renderChat();
    }
  }

  function openSheet(id) {
    if (id === 'sheetProgress') renderProgressSheet();
    if (id === 'sheetSettings') syncSettingsForm();
    $(id).classList.add('is-open');
  }

  function closeSheet(id) {
    $(id).classList.remove('is-open');
  }

  /* ==================== HOME VIEW ==================== */
  function getGreeting() {
    const h = new Date().getHours();
    if (h < 12) return 'Chào buổi sáng';
    if (h < 18) return 'Chào buổi chiều';
    return 'Chào buổi tối';
  }

  function getInitials(name) {
    const parts = (name || 'SM').trim().split(/\s+/);
    if (parts.length === 1) return parts[0].slice(0, 1).toUpperCase();
    return (parts[0][0] + parts[parts.length - 1][0]).toUpperCase();
  }

  function getDailyArticleIndex() {
    if (!articles.length) return 0;
    const now = new Date();
    const daySeed = now.getFullYear() * 366 + now.getMonth() * 31 + now.getDate();
    return daySeed % articles.length;
  }

  function renderHome() {
    $('greetingTime').textContent = getGreeting();
    $('greetingUserName').textContent = state.userName || 'Bạn';
    $('userAvatarInitials').textContent = getInitials(state.userName || 'Bạn');

    const { current } = calcStreaks();
    const readCount = state.readSlugs.length;
    $('streakDot').hidden = current === 0;

    const modelNameMap = {
      offline: 'Phản biện',
      gemini: state.modelName || 'Gemini',
      openai: state.modelName || 'OpenAI'
    };
    $('homeModelLabel').textContent = modelNameMap[state.provider] || 'Phản biện';

    if (current > 0) {
      $('homeStatusText').textContent = `Chuỗi ${current} ngày · ${readCount}/${articles.length} bài`;
    } else {
      $('homeStatusText').textContent = `Aira sẵn sàng · ${readCount}/${articles.length} bài học`;
    }

    $('btnSeeAllArticles').textContent = `Xem tất cả (${articles.length})`;

    // Quick start cards: prioritize 1 unread from each category, then fill up to 6
    const picks = [];
    const seen = new Set();
    const cats = ['hieu-mo-hinh', 'to-chuc-van-hanh', 'tao-gia-tri', 'cai-tien'];
    for (const c of cats) {
      const unread = articles.find((a) => a.categoryId === c && !state.readSlugs.includes(a.slug));
      const any = unread || articles.find((a) => a.categoryId === c);
      if (any && !seen.has(any.slug)) {
        picks.push(any);
        seen.add(any.slug);
      }
    }
    for (const a of articles) {
      if (picks.length >= 6) break;
      if (!seen.has(a.slug)) {
        picks.push(a);
        seen.add(a.slug);
      }
    }

    const SHORT_CAT = {
      'hieu-mo-hinh': 'Mô hình',
      'to-chuc-van-hanh': 'Vận hành',
      'tao-gia-tri': 'Giá trị',
      'cai-tien': 'Cải tiến'
    };

    const rail = $('quickStartRail');
    rail.innerHTML = picks.map((a) => {
      const isDone = state.readSlugs.includes(a.slug);
      const shortCat = SHORT_CAT[a.categoryId] || 'Bài học';
      return `
        <button class="quick-card" data-open-article="${escapeHtml(a.slug)}">
          <div class="quick-card-top">
            <span class="quick-card-ico">${CAT_ICONS[a.categoryId] || CAT_ICONS['cai-tien']}</span>
            <span class="quick-card-cat">${escapeHtml(shortCat)}</span>
          </div>
          <div class="quick-card-title">${escapeHtml(a.title)}</div>
          <div class="quick-card-foot">
            <span>${a.readMin} phút đọc</span>
            ${isDone ? '<span class="quick-card-done">✓ Đã đọc</span>' : ''}
          </div>
        </button>
      `;
    }).join('');

    rail.querySelectorAll('[data-open-article]').forEach((btn) => {
      btn.addEventListener('click', () => openReader(btn.dataset.openArticle, 'home'));
    });

    // Daily strip
    if (articles.length) {
      const dailyArt = articles[getDailyArticleIndex()];
      $('dailyStripTitle').textContent = dailyArt.title;
      const doneToday = state.activeDays.includes(todayStr());
      $('dailyKickerText').textContent = doneToday ? 'Hôm nay đã giữ chuỗi · Luyện thêm' : 'Bài tập phản biện hôm nay';
      $('dailyStripBtnLabel').textContent = doneToday ? 'Tiếp tục' : 'Luyện ngay';
    }
  }

  /* ==================== PRACTICE / VOICE VIEW ==================== */
  function buildDrillFromArticle(article) {
    if (!article) {
      return {
        lead: 'Một quyết định quan trọng bạn đang chần chừ tuần này là gì?',
        sub: 'Hãy tách rõ phần nào là sự thật kiểm chứng được, phần nào chỉ là phỏng đoán.'
      };
    }
    const lead = article.practiceTitle
      ? `${article.title.split(':')[0]}: ${article.practiceTitle}.`
      : article.title;
    const sub = article.description
      ? `Nếu áp dụng ngay vào công việc tuần này, điểm nghẽn hoặc giả định nào bạn cần kiểm tra trước?`
      : 'Hãy nêu một giả thuyết cụ thể và cách kiểm chứng trong 48 giờ.';
    return { lead, sub };
  }

  function renderPracticeDrill() {
    if (!articles.length) return;
    const article = articles[practiceIndex % articles.length];
    const drill = buildDrillFromArticle(article);
    $('practicePromptText').innerHTML = `${escapeHtml(drill.lead)} <span class="prompt-muted">${escapeHtml(drill.sub)}</span>`;
    $('practiceSourceLabel').textContent = `${article.category} · ${article.readMin} phút đọc`;
    $('practiceSourceChip').onclick = () => openReader(article.slug, 'practice');
    $('practiceAnswerInput').value = '';
    $('practiceTranscriptPreview').textContent = '';
    $('practiceTranscriptPreview').classList.remove('has-text');
  }

  function buildWaveformBars() {
    const wrap = $('waveformBars');
    if (wrap.children.length) return;
    for (let i = 0; i < 25; i++) {
      const s = document.createElement('span');
      wrap.appendChild(s);
    }
  }

  function startDotMatrixAnimation() {
    const canvas = $('dotMatrixCanvas');
    if (!canvas) return;
    const ctx = canvas.getContext('2d');
    const size = canvas.width;
    const cx = size / 2;
    const cy = size / 2;
    const maxR = size * 0.44;
    const step = 13.5;

    let t = 0;
    function frame() {
      ctx.clearRect(0, 0, size, size);
      t += isRecording ? 0.08 : 0.025;
      const targetEnergy = isRecording ? 1.0 : ($('practiceAnswerInput').value.trim() ? 0.55 : 0.25);
      dotEnergy += (targetEnergy - dotEnergy) * 0.08;

      for (let y = -maxR; y <= maxR; y += step) {
        for (let x = -maxR; x <= maxR; x += step) {
          const dist = Math.hypot(x, y);
          if (dist > maxR) continue;
          const norm = dist / maxR;
          const wave = Math.sin(norm * 5.2 - t * 2.2) * 0.5 + 0.5;
          const baseRadius = (1 - norm * 0.86) * 4.2;
          const pulse = baseRadius * (0.78 + wave * 0.34 * dotEnergy);
          const alpha = (1 - norm * 0.85) * (0.65 + wave * 0.35);

          ctx.fillStyle = `rgba(17, 17, 16, ${alpha.toFixed(3)})`;
          ctx.beginPath();
          ctx.arc(cx + x, cy + y, Math.max(0.7, pulse), 0, Math.PI * 2);
          ctx.fill();
        }
      }

      // Update waveform bars
      const bars = $('waveformBars').children;
      $('waveformBars').classList.toggle('is-live', isRecording || dotEnergy > 0.45);
      for (let i = 0; i < bars.length; i++) {
        const distCenter = Math.abs(i - (bars.length - 1) / 2) / ((bars.length - 1) / 2);
        const env = 1 - distCenter * 0.72;
        const h = isRecording
          ? 5 + Math.abs(Math.sin(t * 2.6 + i * 0.6)) * 20 * env
          : 4 + Math.abs(Math.sin(t * 1.1 + i * 0.45)) * 7 * env;
        bars[i].style.height = `${h.toFixed(1)}px`;
      }

      dotAnimId = requestAnimationFrame(frame);
    }
    cancelAnimationFrame(dotAnimId);
    dotAnimId = requestAnimationFrame(frame);
  }

  function startPracticeSession() {
    buildWaveformBars();
    renderPracticeDrill();
    practiceSeconds = 0;
    updatePracticeTimerDisplay();
    clearInterval(practiceTimerInterval);
    practiceTimerInterval = setInterval(() => {
      practiceSeconds++;
      updatePracticeTimerDisplay();
    }, 1000);
    startDotMatrixAnimation();
  }

  function stopPracticeSession() {
    clearInterval(practiceTimerInterval);
    cancelAnimationFrame(dotAnimId);
    stopSpeechRecognition();
  }

  function updatePracticeTimerDisplay() {
    const m = String(Math.floor(practiceSeconds / 60)).padStart(2, '0');
    const s = String(practiceSeconds % 60).padStart(2, '0');
    $('practiceTimer').textContent = `${m}:${s}`;
  }

  function toggleSpeechRecognition() {
    if (isRecording) {
      stopSpeechRecognition();
      return;
    }
    const SR = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SR) {
      $('practiceAnswerBox').classList.add('is-open');
      $('btnTogglePracticeKeyboard').classList.add('is-active');
      $('practiceAnswerInput').focus();
      showToast('Trình duyệt không hỗ trợ ghi âm — hãy gõ lập luận của bạn');
      return;
    }

    recognition = new SR();
    recognition.lang = 'vi-VN';
    recognition.continuous = true;
    recognition.interimResults = true;

    let finalTranscript = $('practiceAnswerInput').value.trim();

    recognition.onstart = () => {
      isRecording = true;
      $('btnPracticeMic').classList.add('is-recording');
      $('practiceStateLabel').textContent = 'Aira đang lắng nghe giọng nói của bạn...';
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const res = event.results[i];
        if (res.isFinal) {
          finalTranscript = (finalTranscript + ' ' + res[0].transcript).trim();
        } else {
          interim += res[0].transcript;
        }
      }
      const combined = (finalTranscript + ' ' + interim).trim();
      $('practiceAnswerInput').value = combined;
      const prev = $('practiceTranscriptPreview');
      prev.textContent = combined;
      prev.classList.toggle('has-text', Boolean(combined));
    };

    recognition.onerror = () => {
      stopSpeechRecognition();
      $('practiceAnswerBox').classList.add('is-open');
      $('btnTogglePracticeKeyboard').classList.add('is-active');
      showToast('Không thể dùng micro — bạn có thể gõ trực tiếp');
    };

    recognition.onend = () => {
      isRecording = false;
      $('btnPracticeMic').classList.remove('is-recording');
      $('practiceStateLabel').textContent = 'Nhấn ↑ để gửi lập luận cho Aira phản biện';
    };

    try {
      recognition.start();
    } catch {
      stopSpeechRecognition();
    }
  }

  function stopSpeechRecognition() {
    isRecording = false;
    $('btnPracticeMic').classList.remove('is-recording');
    if (recognition) {
      try { recognition.stop(); } catch {}
      recognition = null;
    }
  }

  function submitPracticeAnswer() {
    const answer = $('practiceAnswerInput').value.trim();
    const article = articles[practiceIndex % articles.length];
    if (!answer) {
      $('practiceAnswerBox').classList.add('is-open');
      $('btnTogglePracticeKeyboard').classList.add('is-active');
      $('practiceAnswerInput').focus();
      showToast('Hãy nói hoặc viết lập luận trước khi gửi');
      return;
    }
    stopSpeechRecognition();
    state.drillsCompleted = (state.drillsCompleted || 0) + 1;
    markTodayActive();
    saveState();

    activeChatArticleSlug = article ? article.slug : null;
    navigate('chat');
    sendChatMessage(`[Thực hành bài: ${article ? article.title : 'Phản biện'}]\n${answer}`);
  }

  /* ==================== AI COACH CHAT VIEW ==================== */
  function findRelevantArticles(query, limit = 2) {
    if (!articles.length) return [];
    if (activeChatArticleSlug) {
      const exact = articles.find((a) => a.slug === activeChatArticleSlug);
      if (exact) return [exact];
    }
    const q = query.toLowerCase();
    const tokens = q.split(/[\s,.;:!?()[\]"']+/).filter((w) => w.length >= 2);
    const scored = articles.map((a) => {
      const hay = `${a.title} ${a.description} ${a.category} ${a.tags.join(' ')}`.toLowerCase();
      let score = 0;
      for (const tok of tokens) {
        if (hay.includes(tok)) score += tok.length > 4 ? 3 : 1;
      }
      return { article: a, score };
    });
    scored.sort((x, y) => y.score - x.score);
    const top = scored.filter((s) => s.score > 0).slice(0, limit).map((s) => s.article);
    if (top.length) return top;
    return [articles[getDailyArticleIndex()]];
  }

  function generateOfflineCoachReply(userText) {
    const matched = findRelevantArticles(userText, 1);
    const art = matched[0];
    const headings = (art && art.headings && art.headings.length)
      ? art.headings.slice(0, 3)
      : ['Làm rõ tình huống thực tế', 'Tách giả định khỏi bằng chứng', 'Chọn một bước kiểm tra nhỏ'];

    const isPractice = userText.startsWith('[Thực hành bài:');
    const intro = isPractice
      ? `Tôi đã đọc lập luận của bạn. Trước khi chốt hướng làm, hãy kiểm tra 3 câu hỏi phản biện nhanh dựa trên khung **${art.category}**:`
      : `Để phân tích sắc bén vấn đề này, tôi gắn khung tham chiếu từ bài **"${art.title}"**. Hãy thử tự phản biện qua 3 góc nhìn:`;

    const questions = [
      `1. **Bằng chứng thực tế:** Điều gì khiến bạn tin giả định hiện tại là đúng — bạn đã thấy dữ liệu/tình huống cụ thể nào trong 7 ngày qua chưa?`,
      `2. **Điểm nghẽn ẩn:** Giữa *kỹ năng*, *quy trình* và *thông tin*, đâu mới là nguyên nhân gốc thay vì triệu chứng bề mặt?`,
      `3. **Thử nghiệm nhỏ:** Theo ý *"${headings[headings.length - 1]}"*, bạn có thể chạy thử một bước nhỏ kiểm chứng được trong 48 giờ tới không?`
    ].join('\n');

    return {
      text: `${intro}\n\n${questions}`,
      cardSlug: art ? art.slug : null
    };
  }

  async function callRealLLM(userText) {
    const matched = findRelevantArticles(userText, 2);
    const contextText = matched.map((a) =>
      `### ${a.title} (${a.category})\nTóm tắt: ${a.description}\nNội dung trích yếu:\n${a.body.slice(0, 2200)}`
    ).join('\n\n---\n\n');

    const systemPrompt = `Bạn là Aira — huấn luyện viên tư duy phản biện và làm việc độc lập bằng tiếng Việt.
Phong cách: ngắn gọn, sắc bén, thực tế, không sáo rỗng. Luôn:
1. Chỉ ra 1 giả định ngầm hoặc điểm mù trong câu nói của người dùng.
2. Đặt 1-2 câu hỏi phản biện trực diện (kiểu Socratic).
3. Gợi ý 1 bước thử nghiệm nhỏ có bằng chứng kiểm tra được trong tuần.
Dựa trên thư viện bài học sau khi phù hợp:\n\n${contextText}`;

    const recent = state.chatHistory.slice(-6).map((m) => ({
      role: m.role === 'user' ? 'user' : 'assistant',
      content: m.text
    }));

    if (state.provider === 'gemini') {
      const model = state.modelName.trim() || 'gemini-2.5-flash';
      const url = `https://generativelanguage.googleapis.com/v1beta/models/${encodeURIComponent(model)}:generateContent?key=${encodeURIComponent(state.apiKey.trim())}`;
      const contents = [
        ...recent.map((m) => ({
          role: m.role === 'user' ? 'user' : 'model',
          parts: [{ text: m.content }]
        })),
        { role: 'user', parts: [{ text: userText }] }
      ];
      const res = await fetch(url, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          systemInstruction: { parts: [{ text: systemPrompt }] },
          contents
        })
      });
      if (!res.ok) throw new Error(`Gemini HTTP ${res.status}`);
      const data = await res.json();
      const reply = data?.candidates?.[0]?.content?.parts?.[0]?.text;
      if (!reply) throw new Error('Không nhận được phản hồi từ Gemini');
      return { text: reply, cardSlug: matched[0]?.slug || null };
    }

    if (state.provider === 'openai') {
      const model = state.modelName.trim() || 'gpt-4o-mini';
      const res = await fetch('https://api.openai.com/v1/chat/completions', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
          'Authorization': `Bearer ${state.apiKey.trim()}`
        },
        body: JSON.stringify({
          model,
          messages: [
            { role: 'system', content: systemPrompt },
            ...recent,
            { role: 'user', content: userText }
          ]
        })
      });
      if (!res.ok) throw new Error(`OpenAI HTTP ${res.status}`);
      const data = await res.json();
      const reply = data?.choices?.[0]?.message?.content;
      if (!reply) throw new Error('Không nhận được phản hồi từ OpenAI');
      return { text: reply, cardSlug: matched[0]?.slug || null };
    }

    return generateOfflineCoachReply(userText);
  }

  function ensureInitialChatMessage() {
    if (state.chatHistory.length > 0 || !articles.length) return;
    const starter = articles[getDailyArticleIndex()];
    state.chatHistory.push({
      role: 'coach',
      text: 'Chào bạn. Tôi là **Aira** — huấn luyện viên tư duy phản biện của bạn. Hãy dán một tình huống công việc bạn đang gặp, hoặc mở bài học gợi ý hôm nay bên dưới để bắt đầu.',
      cardSlug: starter.slug,
      ts: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    });
    saveState();
  }

  function renderSimpleMarkdown(md) {
    const safe = escapeHtml(md);
    const lines = safe.split('\n');
    let out = '';
    let inUl = false;
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed) {
        if (inUl) { out += '</ul>'; inUl = false; }
        continue;
      }
      if (/^[-*]\s+/.test(trimmed)) {
        if (!inUl) { out += '<ul>'; inUl = true; }
        out += `<li>${inlineFormat(trimmed.replace(/^[-*]\s+/, ''))}</li>`;
      } else {
        if (inUl) { out += '</ul>'; inUl = false; }
        out += `<p>${inlineFormat(trimmed)}</p>`;
      }
    }
    if (inUl) out += '</ul>';
    return out;
  }

  function inlineFormat(s) {
    return s
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/`([^`]+)`/g, '<code>$1</code>');
  }

  function renderCoachCardHtml(slug) {
    const art = articles.find((a) => a.slug === slug);
    if (!art) return '';
    const isDone = state.readSlugs.includes(art.slug);
    return `
      <div class="coach-card">
        <div class="coach-card-head">
          <div class="coach-card-id">
            <div class="coach-card-badge-ico">${CAT_ICONS[art.categoryId] || CAT_ICONS['cai-tien']}</div>
            <div class="coach-card-titles">
              <div class="coach-card-name">${escapeHtml(art.title)}</div>
              <div class="coach-card-sub">${escapeHtml(art.category)}</div>
            </div>
          </div>
          <span class="live-pill">
            <span class="ember-dot" style="${isDone ? 'background:var(--accent-green);box-shadow:none;' : ''}"></span>
            <span>${isDone ? 'Đã học' : 'Gợi ý'}</span>
          </span>
        </div>
        <div class="coach-metrics">
          <div class="coach-metric-box">
            <div class="coach-metric-val">${art.readMin} phút</div>
            <div class="coach-metric-lbl">Thời lượng</div>
          </div>
          <div class="coach-metric-box">
            <div class="coach-metric-val">${art.headings.length} phần</div>
            <div class="coach-metric-lbl">Cấu trúc</div>
          </div>
          <div class="coach-metric-box">
            <div class="coach-metric-val">${isDone ? 'Xong' : 'Mới'}</div>
            <div class="coach-metric-lbl">Trạng thái</div>
          </div>
        </div>
        <div class="coach-card-actions">
          <button class="btn-pill-dark" data-card-read="${escapeHtml(art.slug)}">Đọc bài đầy đủ</button>
          <button class="btn-pill-soft" data-card-done="${escapeHtml(art.slug)}">${isDone ? '✓ Đã đọc' : 'Đánh dấu xong'}</button>
        </div>
      </div>
    `;
  }

  function renderChat(isThinking = false) {
    ensureInitialChatMessage();
    const box = $('chatMessages');
    const modeNote = state.provider === 'offline'
      ? 'Socratic nội bộ'
      : (state.provider === 'gemini' ? 'Gemini AI' : 'OpenAI');
    $('chatStatusSub').textContent = isThinking ? 'Đang phân tích...' : `Sẵn sàng · ${modeNote}`;

    let html = `<div class="chat-timestamp">Hôm nay</div>`;
    for (const msg of state.chatHistory) {
      if (msg.role === 'user') {
        html += `
          <div class="msg-row is-user">
            <div class="msg-bubble-user">${escapeHtml(msg.text)}</div>
          </div>
        `;
      } else {
        html += `
          <div class="msg-row">
            <div class="mini-orb"></div>
            <div class="msg-coach-col">
              <div class="msg-coach-text">${renderSimpleMarkdown(msg.text)}</div>
              ${msg.cardSlug ? renderCoachCardHtml(msg.cardSlug) : ''}
            </div>
          </div>
        `;
      }
    }

    if (isThinking) {
      html += `
        <div class="msg-row">
          <div class="mini-orb"></div>
          <div class="typing-pill">
            <span class="typing-dots"><i></i><i></i><i></i></span>
            <span>Aira đang phản biện...</span>
          </div>
        </div>
      `;
    }

    box.innerHTML = html;
    box.scrollTop = box.scrollHeight;

    box.querySelectorAll('[data-card-read]').forEach((btn) => {
      btn.addEventListener('click', () => openReader(btn.dataset.cardRead, 'chat'));
    });
    box.querySelectorAll('[data-card-done]').forEach((btn) => {
      btn.addEventListener('click', () => {
        toggleArticleRead(btn.dataset.cardDone);
        renderChat(false);
      });
    });
  }

  async function sendChatMessage(rawText) {
    const text = (rawText || '').trim();
    if (!text) return;

    state.chatHistory.push({
      role: 'user',
      text,
      ts: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
    });
    markTodayActive();
    saveState();
    renderChat(true);

    try {
      let replyObj;
      if (state.provider !== 'offline' && state.apiKey.trim()) {
        replyObj = await callRealLLM(text);
      } else {
        await new Promise((r) => setTimeout(r, 420));
        replyObj = generateOfflineCoachReply(text);
      }
      state.chatHistory.push({
        role: 'coach',
        text: replyObj.text,
        cardSlug: replyObj.cardSlug,
        ts: new Date().toLocaleTimeString('vi-VN', { hour: '2-digit', minute: '2-digit' })
      });
    } catch (err) {
      const fallback = generateOfflineCoachReply(text);
      state.chatHistory.push({
        role: 'coach',
        text: `*(Không gọi được API: ${err.message} — chuyển sang Socratic nội bộ)*\n\n${fallback.text}`,
        cardSlug: fallback.cardSlug
      });
    }
    activeChatArticleSlug = null;
    saveState();
    renderChat(false);
  }

  /* ==================== LIBRARY & READER ==================== */
  function renderLibrary() {
    $('libraryHeaderCount').textContent = `Thư viện · ${state.readSlugs.length}/${articles.length} đã đọc`;

    const filtersEl = $('libraryFilters');
    filtersEl.innerHTML = CATEGORIES.map((c) => {
      const active = libraryFilter === c.id ? 'is-active' : '';
      return `<button class="filter-pill ${active}" data-filter="${c.id}">${escapeHtml(c.label)}</button>`;
    }).join('');

    filtersEl.querySelectorAll('[data-filter]').forEach((btn) => {
      btn.addEventListener('click', () => {
        libraryFilter = btn.dataset.filter;
        renderLibrary();
      });
    });

    const q = libraryQuery.trim().toLowerCase();
    const filtered = articles.filter((a) => {
      if (libraryFilter === 'unread' && state.readSlugs.includes(a.slug)) return false;
      if (libraryFilter === 'done' && !state.readSlugs.includes(a.slug)) return false;
      if (!['all', 'unread', 'done'].includes(libraryFilter) && a.categoryId !== libraryFilter) return false;
      if (!q) return true;
      const hay = `${a.title} ${a.description} ${a.category} ${a.tags.join(' ')}`.toLowerCase();
      return hay.includes(q);
    });

    const listEl = $('libraryList');
    if (!filtered.length) {
      listEl.innerHTML = `<div style="text-align:center;color:var(--ink-muted);padding:40px 16px;font-size:14px;">Không tìm thấy bài viết phù hợp.</div>`;
      return;
    }

    listEl.innerHTML = filtered.map((a) => {
      const isDone = state.readSlugs.includes(a.slug);
      return `
        <button class="article-card" data-open-article="${escapeHtml(a.slug)}">
          <div class="article-card-meta">
            <span>${escapeHtml(a.category)}</span>
            <span>${a.readMin} phút đọc</span>
          </div>
          <div class="article-card-title">${escapeHtml(a.title)}</div>
          <div class="article-card-desc">${escapeHtml(a.description)}</div>
          <div class="article-card-tags">
            <div class="tag-row">
              ${a.tags.slice(0, 3).map((t) => `<span class="tag-chip">#${escapeHtml(t)}</span>`).join('')}
            </div>
            ${isDone ? '<span class="read-badge">✓ Đã đọc</span>' : ''}
          </div>
        </button>
      `;
    }).join('');

    listEl.querySelectorAll('[data-open-article]').forEach((btn) => {
      btn.addEventListener('click', () => openReader(btn.dataset.openArticle, 'library'));
    });
  }

  function renderFullMarkdown(md) {
    const lines = md.replace(/\r\n/g, '\n').split('\n');
    let html = '';
    let i = 0;

    const resolveUrl = (href) => {
      if (/^https?:\/\//i.test(href)) return href;
      if (href.startsWith('/')) return `https://congtymotnguoi.com${href}`;
      return href;
    };

    const fmtInline = (txt) => escapeHtml(txt)
      .replace(/!\[([^\]]*)\]\(([^)]+)\)/g, (_, alt, src) => {
        const full = resolveUrl(src.trim());
        return `<figure><img src="${full}" alt="${alt}" loading="lazy">${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`;
      })
      .replace(/`([^`]+)`/g, '<code>$1</code>')
      .replace(/\*\*(.+?)\*\*/g, '<strong>$1</strong>')
      .replace(/\*(.+?)\*/g, '<em>$1</em>')
      .replace(/\[([^\]]+)\]\(([^)]+)\)/g, (_, label, href) => {
        const cleanHref = href.trim();
        const internalMatch = cleanHref.match(/^(?:https?:\/\/congtymotnguoi\.com)?\/bai-viet\/([^/#?]+)/);
        if (internalMatch) {
          return `<a href="#article-${internalMatch[1]}" class="md-link" data-internal-slug="${internalMatch[1]}">${label}</a>`;
        }
        return `<a href="${resolveUrl(cleanHref)}" target="_blank" rel="noopener" class="md-link">${label}</a>`;
      });

    while (i < lines.length) {
      const line = lines[i];
      const trimmed = line.trim();

      if (!trimmed) { i++; continue; }

      // Standalone image line
      const imgMatch = trimmed.match(/^!\[([^\]]*)\]\(([^)]+)\)$/);
      if (imgMatch) {
        const alt = escapeHtml(imgMatch[1]);
        const full = resolveUrl(imgMatch[2].trim());
        html += `<figure><img src="${full}" alt="${alt}" loading="lazy">${alt ? `<figcaption>${alt}</figcaption>` : ''}</figure>`;
        i++; continue;
      }

      // Code fence
      if (trimmed.startsWith('```')) {
        let code = [];
        i++;
        while (i < lines.length && !lines[i].trim().startsWith('```')) {
          code.push(lines[i]);
          i++;
        }
        i++;
        html += `<pre><code>${escapeHtml(code.join('\n'))}</code></pre>`;
        continue;
      }

      // Headings
      if (trimmed.startsWith('### ')) {
        html += `<h3>${fmtInline(trimmed.slice(4))}</h3>`;
        i++; continue;
      }
      if (trimmed.startsWith('## ')) {
        html += `<h2>${fmtInline(trimmed.slice(3))}</h2>`;
        i++; continue;
      }
      if (trimmed.startsWith('# ')) {
        html += `<h2>${fmtInline(trimmed.slice(2))}</h2>`;
        i++; continue;
      }

      // Horizontal rule
      if (/^---+$/.test(trimmed)) {
        html += '<hr style="border:none;border-top:1px solid var(--border-subtle);margin:22px 0;">';
        i++; continue;
      }

      // Blockquote
      if (trimmed.startsWith('>')) {
        let bq = [];
        while (i < lines.length && lines[i].trim().startsWith('>')) {
          bq.push(lines[i].trim().replace(/^>\s?/, ''));
          i++;
        }
        html += `<blockquote>${fmtInline(bq.join(' '))}</blockquote>`;
        continue;
      }

      // Table
      if (trimmed.startsWith('|') && i + 1 < lines.length && /^\|[\s:|-]+\|$/.test(lines[i + 1].trim())) {
        const parseRow = (r) => r.trim().replace(/^\||\|$/g, '').split('|').map((c) => fmtInline(c.trim()));
        const headers = parseRow(lines[i]);
        i += 2;
        let rows = [];
        while (i < lines.length && lines[i].trim().startsWith('|')) {
          rows.push(parseRow(lines[i]));
          i++;
        }
        html += `<div class="table-scroll"><table><thead><tr>${headers.map((h) => `<th>${h}</th>`).join('')}</tr></thead><tbody>${rows.map((r) => `<tr>${r.map((c) => `<td>${c}</td>`).join('')}</tr>`).join('')}</tbody></table></div>`;
        continue;
      }

      // Task checklist
      if (/^[-*]\s+\[[ xX]\]\s+/.test(trimmed)) {
        let items = [];
        while (i < lines.length && /^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trim())) {
          const t = lines[i].trim();
          const checked = /^[-*]\s+\[[xX]\]/.test(t);
          const text = fmtInline(t.replace(/^[-*]\s+\[[ xX]\]\s+/, ''));
          items.push(`<li class="task-item"><input type="checkbox" ${checked ? 'checked' : ''}><span>${text}</span></li>`);
          i++;
        }
        html += `<ul class="task-list">${items.join('')}</ul>`;
        continue;
      }

      // Unordered list
      if (/^[-*]\s+/.test(trimmed)) {
        let items = [];
        while (i < lines.length && /^[-*]\s+/.test(lines[i].trim()) && !/^[-*]\s+\[[ xX]\]\s+/.test(lines[i].trim())) {
          items.push(fmtInline(lines[i].trim().replace(/^[-*]\s+/, '')));
          i++;
        }
        html += `<ul>${items.map((it) => `<li>${it}</li>`).join('')}</ul>`;
        continue;
      }

      // Ordered list
      if (/^\d+\.\s+/.test(trimmed)) {
        let items = [];
        while (i < lines.length && /^\d+\.\s+/.test(lines[i].trim())) {
          items.push(fmtInline(lines[i].trim().replace(/^\d+\.\s+/, '')));
          i++;
        }
        html += `<ol>${items.map((it) => `<li>${it}</li>`).join('')}</ol>`;
        continue;
      }

      // Paragraph
      let para = [trimmed];
      i++;
      while (
        i < lines.length &&
        lines[i].trim() &&
        !/^(#{1,3}\s|>|```|[-*]\s|\d+\.\s|\||---|!\[)/.test(lines[i].trim())
      ) {
        para.push(lines[i].trim());
        i++;
      }
      html += `<p>${fmtInline(para.join(' '))}</p>`;
    }

    return html;
  }

  function openReader(slug, returnTo = 'library') {
    const art = articles.find((a) => a.slug === slug);
    if (!art) return;
    activeReaderSlug = slug;
    readerReturnView = returnTo;

    $('readerKicker').textContent = `${art.category} · ${art.published || ''}`;
    $('readerTitle').textContent = art.title;
    $('readerDesc').textContent = art.description;
    $('readerReadTime').textContent = `${art.readMin} phút đọc`;
    $('readerBody').innerHTML = renderFullMarkdown(art.body);
    $('readerBody').querySelectorAll('[data-internal-slug]').forEach((a) => {
      a.addEventListener('click', (e) => {
        e.preventDefault();
        openReader(a.dataset.internalSlug, returnTo);
      });
    });
    $('readerScroll').scrollTop = 0;
    $('readerProgressBar').style.width = '0%';

    syncReaderReadButton();
    navigate('reader');
  }

  function syncReaderReadButton() {
    const isDone = state.readSlugs.includes(activeReaderSlug);
    $('btnReaderMarkDone').textContent = isDone ? '✓ Đã hoàn thành' : 'Đánh dấu đã đọc';
    $('btnToggleReadTop').style.background = isDone ? 'var(--ink-primary)' : 'var(--bg-surface)';
    $('btnToggleReadTop').style.color = isDone ? '#FFFFFF' : 'var(--ink-primary)';
  }

  function toggleArticleRead(slug) {
    if (!slug) return;
    const idx = state.readSlugs.indexOf(slug);
    if (idx >= 0) {
      state.readSlugs.splice(idx, 1);
      showToast('Đã bỏ đánh dấu đã đọc');
    } else {
      state.readSlugs.push(slug);
      markTodayActive();
      showToast('Đã đánh dấu hoàn thành · Giữ chuỗi hôm nay!');
    }
    saveState();
  }

  /* ==================== PROGRESS & SETTINGS SHEETS ==================== */
  function renderProgressSheet() {
    const { current, best } = calcStreaks();
    $('statStreak').textContent = current;
    $('statRead').textContent = `${state.readSlugs.length}/${articles.length}`;
    $('statDrills').textContent = state.drillsCompleted || 0;
    $('statBestStreak').textContent = `Kỷ lục: ${best} ngày`;

    // Last 7 days
    const weekEl = $('weekDotsRow');
    const dayLabels = ['CN', 'T2', 'T3', 'T4', 'T5', 'T6', 'T7'];
    const today = new Date();
    today.setHours(0, 0, 0, 0);
    let weekHtml = '';
    for (let i = 6; i >= 0; i--) {
      const d = new Date(today.getTime() - i * 86400000);
      const ds = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
      const done = state.activeDays.includes(ds);
      const isToday = i === 0;
      weekHtml += `
        <div class="day-pill">
          <div class="day-dot ${done ? 'is-done' : ''} ${isToday ? 'is-today' : ''}">${done ? '✓' : d.getDate()}</div>
          <span>${dayLabels[d.getDay()]}</span>
        </div>
      `;
    }
    weekEl.innerHTML = weekHtml;

    // Category breakdown
    const catList = [
      { id: 'hieu-mo-hinh', label: 'Hiểu mô hình' },
      { id: 'to-chuc-van-hanh', label: 'Tổ chức vận hành' },
      { id: 'tao-gia-tri', label: 'Tạo & phân phối giá trị' },
      { id: 'cai-tien', label: 'Cải tiến có bằng chứng' }
    ];
    $('catProgressList').innerHTML = catList.map((c) => {
      const total = articles.filter((a) => a.categoryId === c.id).length;
      const done = articles.filter((a) => a.categoryId === c.id && state.readSlugs.includes(a.slug)).length;
      const pct = total ? Math.round((done / total) * 100) : 0;
      return `
        <div class="cat-prog-item">
          <div class="cat-prog-top">
            <span>${escapeHtml(c.label)}</span>
            <span style="color:var(--ink-muted);">${done}/${total}</span>
          </div>
          <div class="cat-prog-bar"><div class="cat-prog-fill" style="width:${pct}%"></div></div>
        </div>
      `;
    }).join('');
  }

  function syncSettingsForm() {
    $('inputUserName').value = state.userName || 'Bạn';
    $('selectProvider').value = state.provider || 'offline';
    $('inputApiKey').value = state.apiKey || '';
    $('inputModelName').value = state.modelName || '';
    toggleProviderFields();
  }

  function toggleProviderFields() {
    const prov = $('selectProvider').value;
    const needsKey = prov !== 'offline';
    $('groupApiKey').hidden = !needsKey;
    $('groupModelName').hidden = !needsKey;
    if (prov === 'gemini') $('inputModelName').placeholder = 'gemini-2.5-flash';
    if (prov === 'openai') $('inputModelName').placeholder = 'gpt-4o-mini';
  }

  /* ==================== EVENTS & INIT ==================== */
  function bindEvents() {
    // Global data-nav
    document.querySelectorAll('[data-nav]').forEach((btn) => {
      btn.addEventListener('click', () => navigate(btn.dataset.nav));
    });

    // Sheet close buttons & backdrop click
    document.querySelectorAll('[data-close-sheet]').forEach((btn) => {
      btn.addEventListener('click', () => closeSheet(btn.dataset.closeSheet));
    });
    document.querySelectorAll('.sheet-backdrop').forEach((bg) => {
      bg.addEventListener('click', (e) => {
        if (e.target === bg) closeSheet(bg.id);
      });
    });

    // Home interactions
    $('btnOpenProgress').addEventListener('click', () => openSheet('sheetProgress'));
    $('btnLibraryProgress').addEventListener('click', () => openSheet('sheetProgress'));
    $('btnOpenLibraryTop').addEventListener('click', () => navigate('library'));
    $('btnSeeAllArticles').addEventListener('click', () => navigate('library'));
    $('btnOpenSettingsFromProfile').addEventListener('click', () => openSheet('sheetSettings'));
    $('btnHomeModelPill').addEventListener('click', () => openSheet('sheetSettings'));
    $('homeStatusPill').addEventListener('click', () => openSheet('sheetProgress'));
    $('btnPickArticleContext').addEventListener('click', () => navigate('library'));

    $('heroOrbTrigger').addEventListener('click', () => {
      practiceIndex = getDailyArticleIndex();
      navigate('practice');
    });
    $('btnStartDailyPractice').addEventListener('click', () => {
      practiceIndex = getDailyArticleIndex();
      navigate('practice');
    });

    const homeInput = $('homePromptInput');
    const updateHomeActionIcon = () => {
      const hasText = homeInput.value.trim().length > 0;
      $('homeActionIcon').innerHTML = hasText
        ? '<path d="M12 19V5"/><path d="m5 12 7-7 7 7"/>'
        : '<path d="M12 2a3 3 0 0 0-3 3v7a3 3 0 0 0 6 0V5a3 3 0 0 0-3-3Z"/><path d="M19 10v2a7 7 0 0 1-14 0v-2"/><line x1="12" y1="19" x2="12" y2="22"/>';
    };
    homeInput.addEventListener('input', updateHomeActionIcon);
    homeInput.addEventListener('keydown', (e) => {
      if (e.key === 'Enter' && !e.shiftKey) {
        e.preventDefault();
        const val = homeInput.value.trim();
        if (val) {
          homeInput.value = '';
          updateHomeActionIcon();
          navigate('chat');
          sendChatMessage(val);
        }
      }
    });
    $('btnHomeSendOrVoice').addEventListener('click', () => {
      const val = homeInput.value.trim();
      if (val) {
        homeInput.value = '';
        updateHomeActionIcon();
        navigate('chat');
        sendChatMessage(val);
      } else {
        practiceIndex = getDailyArticleIndex();
        navigate('practice');
      }
    });

    // Practice interactions
    $('btnNextDrill').addEventListener('click', () => {
      practiceIndex = (practiceIndex + 1) % Math.max(1, articles.length);
      renderPracticeDrill();
    });
    $('btnTogglePracticeKeyboard').addEventListener('click', () => {
      const box = $('practiceAnswerBox');
      const open = box.classList.toggle('is-open');
      $('btnTogglePracticeKeyboard').classList.toggle('is-active', open);
      if (open) $('practiceAnswerInput').focus();
    });
    $('btnPracticeMic').addEventListener('click', toggleSpeechRecognition);
    $('btnSubmitPractice').addEventListener('click', submitPracticeAnswer);

    // Chat interactions
    $('btnChatSettings').addEventListener('click', () => openSheet('sheetSettings'));
    $('btnChatAttachArticle').addEventListener('click', () => navigate('library'));
    $('btnChatSend').addEventListener('click', () => {
      const inp = $('chatInput');
      const val = inp.value.trim();
      if (!val) return;
      inp.value = '';
      sendChatMessage(val);
    });
    $('chatInput').addEventListener('keydown', (e) => {
      if (e.key === 'Enter') {
        e.preventDefault();
        $('btnChatSend').click();
      }
    });
    $('chatSuggestions').querySelectorAll('.suggestion-chip').forEach((chip) => {
      chip.addEventListener('click', () => sendChatMessage(chip.dataset.prompt));
    });

    // Library search
    $('librarySearch').addEventListener('input', (e) => {
      libraryQuery = e.target.value;
      renderLibrary();
    });

    // Reader interactions
    $('btnReaderBack').addEventListener('click', () => navigate(readerReturnView));
    $('btnToggleReadTop').addEventListener('click', () => {
      toggleArticleRead(activeReaderSlug);
      syncReaderReadButton();
    });
    $('btnReaderMarkDone').addEventListener('click', () => {
      toggleArticleRead(activeReaderSlug);
      syncReaderReadButton();
    });
    $('btnReaderPracticeAI').addEventListener('click', () => {
      const art = articles.find((a) => a.slug === activeReaderSlug);
      activeChatArticleSlug = activeReaderSlug;
      navigate('chat');
      if (art) {
        sendChatMessage(`Tôi vừa đọc bài "${art.title}". Hãy hỏi tôi 1 tình huống phản biện thực tế để kiểm tra xem tôi đã hiểu và áp dụng được chưa.`);
      }
    });
    $('readerScroll').addEventListener('scroll', () => {
      const el = $('readerScroll');
      const max = el.scrollHeight - el.clientHeight;
      const pct = max > 0 ? Math.min(100, (el.scrollTop / max) * 100) : 0;
      $('readerProgressBar').style.width = `${pct}%`;
    });

    // Settings sheet
    $('selectProvider').addEventListener('change', toggleProviderFields);
    $('btnSaveSettings').addEventListener('click', () => {
      state.userName = $('inputUserName').value.trim() || 'Bạn';
      state.provider = $('selectProvider').value;
      state.apiKey = $('inputApiKey').value.trim();
      state.modelName = $('inputModelName').value.trim();
      saveState();
      closeSheet('sheetSettings');
      renderHome();
      if (currentView === 'chat') renderChat();
      showToast('Đã lưu cài đặt');
    });
    $('btnClearChat').addEventListener('click', () => {
      state.chatHistory = [];
      saveState();
      closeSheet('sheetSettings');
      if (currentView === 'chat') renderChat();
      showToast('Đã làm mới cuộc trò chuyện');
    });
  }

  async function init() {
    // Lock iOS Safari pinch-zoom (double-tap zoom is disabled via CSS touch-action: manipulation)
    document.addEventListener('gesturestart', (e) => e.preventDefault(), { passive: false });
    document.addEventListener('gesturechange', (e) => e.preventDefault(), { passive: false });

    bindEvents();
    try {
      const res = await fetch('./articles.json');
      articles = await res.json();
    } catch {
      articles = [];
      showToast('Không thể tải dữ liệu bài viết');
    }
    practiceIndex = getDailyArticleIndex();
    renderHome();

    if ('serviceWorker' in navigator) {
      navigator.serviceWorker.register('./sw.js').catch(() => {});
    }
  }

  init();
})();
