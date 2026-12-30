(function () {
  const STORAGE_KEY = 'et66_ledger_state_v1';

  const DEFAULT_STATE = {
    initialized: false,
    initialAsset: 0,
    transactions: [],
    soundEnabled: true
  };

  let state = loadState();

  // Keypad runtime state
  let keypadExpr = '';
  let keypadMode = 'expense'; // 'expense' (OUT) | 'income' (IN)
  let toastTimer = null;

  // Speech recognition runtime
  let recognition = null;
  let isListening = false;
  let audioCtx = null;

  // DOM refs
  const displayArea = document.getElementById('displayArea');
  const monthVal = document.getElementById('monthVal');
  const displayStatus = document.getElementById('displayStatus');
  const displayDigits = document.getElementById('displayDigits');
  const btnLog = document.getElementById('btnLog');
  const btnAdj = document.getElementById('btnAdj');
  const btnStat = document.getElementById('btnStat');
  const btnModeToggle = document.getElementById('btnModeToggle');
  const btnVoice = document.getElementById('btnVoice');
  const btnUndo = document.getElementById('btnUndo');
  const btnTypeTrigger = document.getElementById('btnTypeTrigger');
  const keypad = document.getElementById('keypad');
  const nlBar = document.getElementById('nlBar');
  const nlForm = document.getElementById('nlForm');
  const nlInput = document.getElementById('nlInput');
  const nlClose = document.getElementById('nlClose');
  const toast = document.getElementById('toast');
  const toastMsg = document.getElementById('toastMsg');
  const toastUndo = document.getElementById('toastUndo');
  const onboardingModal = document.getElementById('onboardingModal');
  const onboardingForm = document.getElementById('onboardingForm');
  const initAssetInput = document.getElementById('initAssetInput');
  const drawerBackdrop = document.getElementById('drawerBackdrop');
  const drawerTitle = document.getElementById('drawerTitle');
  const drawerBody = document.getElementById('drawerBody');
  const drawerClose = document.getElementById('drawerClose');
  const drawerSettingsBtn = document.getElementById('drawerSettingsBtn');

  function loadState() {
    try {
      const raw = localStorage.getItem(STORAGE_KEY);
      if (!raw) return { ...DEFAULT_STATE };
      const parsed = JSON.parse(raw);
      return {
        ...DEFAULT_STATE,
        ...parsed,
        transactions: Array.isArray(parsed.transactions) ? parsed.transactions : []
      };
    } catch {
      return { ...DEFAULT_STATE };
    }
  }

  function saveState() {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(state));
  }

  function getTotalAsset() {
    const delta = state.transactions.reduce((sum, tx) => sum + tx.signedAmount, 0);
    return Math.round((state.initialAsset + delta) * 100) / 100;
  }

  function getMonthlySummary() {
    const now = new Date();
    const y = now.getFullYear();
    const m = now.getMonth();
    let income = 0;
    let expense = 0;
    const byCategory = {};

    for (const tx of state.transactions) {
      const d = new Date(tx.timestamp);
      if (d.getFullYear() === y && d.getMonth() === m) {
        if (tx.type === 'income') {
          income += tx.amount;
        } else if (tx.type === 'expense') {
          expense += tx.amount;
          const cat = tx.category || '其他';
          byCategory[cat] = (byCategory[cat] || 0) + tx.amount;
        }
      }
    }

    return {
      income: Math.round(income * 100) / 100,
      expense: Math.round(expense * 100) / 100,
      net: Math.round((income - expense) * 100) / 100,
      byCategory
    };
  }

  function formatNumber(num) {
    const isInt = Math.abs(num - Math.round(num)) < 0.001;
    return num.toLocaleString('en-US', {
      minimumFractionDigits: isInt ? 0 : 2,
      maximumFractionDigits: 2
    });
  }

  function playClick(pitch = 620) {
    if (!state.soundEnabled) return;
    try {
      const Ctx = window.AudioContext || window.webkitAudioContext;
      if (!Ctx) return;
      if (!audioCtx) audioCtx = new Ctx();
      if (audioCtx.state === 'suspended') audioCtx.resume();
      const osc = audioCtx.createOscillator();
      const gain = audioCtx.createGain();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(pitch, audioCtx.currentTime);
      osc.frequency.exponentialRampToValueAtTime(160, audioCtx.currentTime + 0.025);
      gain.gain.setValueAtTime(0.05, audioCtx.currentTime);
      gain.gain.exponentialRampToValueAtTime(0.001, audioCtx.currentTime + 0.028);
      osc.connect(gain);
      gain.connect(audioCtx.destination);
      osc.start();
      osc.stop(audioCtx.currentTime + 0.03);
    } catch {
      // Ignore audio errors
    }
  }

  function applyDigitSizing(text) {
    displayDigits.classList.remove('medium-font', 'small-font');
    if (text.length > 11) {
      displayDigits.classList.add('small-font');
    } else if (text.length > 8) {
      displayDigits.classList.add('medium-font');
    }
  }

  function renderDisplay(pulse = false) {
    const total = getTotalAsset();
    const monthly = getMonthlySummary();
    const netSign = monthly.net > 0 ? '+' : '';
    monthVal.textContent = `${netSign}${formatNumber(monthly.net)}`;

    // Sync IN / OUT circle button
    if (keypadMode === 'income') {
      btnModeToggle.textContent = 'IN';
      btnModeToggle.classList.remove('circle-orange');
      btnModeToggle.classList.add('circle-green');
    } else {
      btnModeToggle.textContent = 'OUT';
      btnModeToggle.classList.remove('circle-green');
      btnModeToggle.classList.add('circle-orange');
    }

    if (keypadExpr) {
      const prettyExpr = keypadExpr.replace(/\*/g, '×').replace(/\//g, '÷');
      displayDigits.textContent = prettyExpr;
      applyDigitSizing(prettyExpr);
      displayStatus.classList.remove('listening');
      displayStatus.textContent = keypadMode === 'income' ? '收入 (+) · 按 = 確認' : '支出 (-) · 按 = 確認';
    } else {
      const formatted = formatNumber(total);
      displayDigits.textContent = formatted;
      applyDigitSizing(formatted);
      if (!isListening) {
        displayStatus.classList.remove('listening');
        const latest = state.transactions[0];
        if (latest) {
          const sign = latest.signedAmount >= 0 ? '+' : '-';
          displayStatus.textContent = `${sign}${formatNumber(Math.abs(latest.signedAmount))} ${latest.note}`;
        } else {
          displayStatus.textContent = '';
        }
      }
    }

    if (pulse) {
      displayDigits.classList.remove('pulse');
      void displayDigits.offsetWidth;
      displayDigits.classList.add('pulse');
    }
  }

  function showToast(message, showUndoBtn = false) {
    toastMsg.textContent = message;
    toastUndo.style.display = showUndoBtn ? 'inline-block' : 'none';
    toast.classList.add('show');
    clearTimeout(toastTimer);
    toastTimer = setTimeout(() => {
      toast.classList.remove('show');
    }, 3800);
  }

  function addTransaction({ type, amount, signedAmount, note, category }) {
    const tx = {
      id: Date.now().toString(36) + Math.random().toString(36).slice(2, 6),
      type,
      amount: Math.round(Math.abs(amount) * 100) / 100,
      signedAmount: Math.round(signedAmount * 100) / 100,
      note: note || (type === 'income' ? '收入' : '支出'),
      category: category || (type === 'income' ? '收入' : '其他'),
      timestamp: Date.now()
    };
    state.transactions.unshift(tx);
    saveState();
    renderDisplay(true);

    const sign = tx.signedAmount >= 0 ? '+' : '-';
    showToast(`已記帳：${sign}$${formatNumber(tx.amount)} · ${tx.note}`, true);
  }

  function undoOrClear() {
    if (keypadExpr) {
      // If user is mid-typing, W clears the typed expression first
      keypadExpr = '';
      playClick(420);
      renderDisplay();
      return;
    }
    if (state.transactions.length === 0) {
      showToast('目前未有任何紀錄可撤銷', false);
      return;
    }
    const removed = state.transactions.shift();
    saveState();
    renderDisplay(true);
    playClick(360);
    const sign = removed.signedAmount >= 0 ? '+' : '-';
    showToast(`已撤銷：${sign}$${formatNumber(removed.amount)} ${removed.note}`, false);
  }

  function handleNaturalLanguage(rawText) {
    const res = window.LedgerParser.parse(rawText);
    if (!res.ok) {
      showToast(res.error, false);
      return false;
    }
    playClick(760);
    addTransaction({
      type: res.type,
      amount: res.amount,
      signedAmount: res.signedAmount,
      note: res.note,
      category: res.category
    });
    return true;
  }

  function evalMathExpr(expr) {
    const cleaned = expr.replace(/[^0-9+\-*/.]/g, '');
    if (!cleaned) return null;
    try {
      const fn = new Function(`"use strict"; return (${cleaned});`);
      const val = fn();
      if (typeof val !== 'number' || !isFinite(val)) return null;
      return Math.round(val * 100) / 100;
    } catch {
      return null;
    }
  }

  function commitKeypadAmount() {
    if (!keypadExpr) {
      openNlBar();
      return;
    }
    const val = evalMathExpr(keypadExpr);
    if (val === null || val <= 0) {
      showToast('金額需大於 0', false);
      return;
    }
    const amount = Math.abs(val);
    const type = keypadMode;
    const signedAmount = type === 'income' ? amount : -amount;
    addTransaction({
      type,
      amount,
      signedAmount,
      note: type === 'income' ? '收入' : '支出',
      category: type === 'income' ? '收入' : '其他'
    });
    keypadExpr = '';
    renderDisplay(true);
  }

  function handleKeypadClick(e) {
    const btn = e.target.closest('button[data-digit], button[data-op], button[data-action]');
    if (!btn) return;

    const digit = btn.dataset.digit;
    const op = btn.dataset.op;
    const action = btn.dataset.action;

    playClick(digit !== undefined ? 580 : 660);

    if (digit !== undefined) {
      if (digit === '.') {
        const parts = keypadExpr.split(/[+\-*/]/);
        if (parts[parts.length - 1].includes('.')) return;
        if (!keypadExpr || /[+\-*/]$/.test(keypadExpr)) {
          keypadExpr += '0.';
        } else {
          keypadExpr += '.';
        }
      } else {
        if (keypadExpr === '0') keypadExpr = digit;
        else keypadExpr += digit;
      }
      renderDisplay();
      return;
    }

    if (op) {
      if (!keypadExpr) {
        if (op === '+') keypadMode = 'income';
        if (op === '-') keypadMode = 'expense';
        renderDisplay();
        return;
      }
      if (/[+\-*/]$/.test(keypadExpr)) {
        keypadExpr = keypadExpr.slice(0, -1) + op;
      } else {
        keypadExpr += op;
      }
      renderDisplay();
      return;
    }

    if (action === 'eval') {
      if (!keypadExpr) return;
      if (/[+\-*/]/.test(keypadExpr)) {
        const val = evalMathExpr(keypadExpr);
        if (val !== null) {
          keypadExpr = String(val);
          renderDisplay(true);
        }
      } else {
        commitKeypadAmount();
      }
      return;
    }
  }

  // Quick Natural Language Input Bar
  function openNlBar() {
    nlBar.classList.remove('hidden');
    setTimeout(() => nlInput.focus(), 40);
  }

  function closeNlBar() {
    nlBar.classList.add('hidden');
    nlInput.blur();
  }

  // Voice Recognition (Cantonese zh-HK)
  function toggleVoice() {
    const SpeechRec = window.SpeechRecognition || window.webkitSpeechRecognition;
    if (!SpeechRec) {
      showToast('瀏覽器未支援語音，已為你打開文字輸入', false);
      openNlBar();
      return;
    }

    if (isListening && recognition) {
      recognition.stop();
      return;
    }

    playClick(820);
    recognition = new SpeechRec();
    recognition.lang = 'zh-HK';
    recognition.interimResults = true;
    recognition.continuous = false;
    recognition.maxAlternatives = 1;

    let finalTranscript = '';

    recognition.onstart = () => {
      isListening = true;
      btnVoice.classList.add('listening');
      displayStatus.classList.add('listening');
      displayStatus.textContent = '● 聆聽中…';
    };

    recognition.onresult = (event) => {
      let interim = '';
      for (let i = event.resultIndex; i < event.results.length; i++) {
        const t = event.results[i][0].transcript;
        if (event.results[i].isFinal) {
          finalTranscript += t;
        } else {
          interim += t;
        }
      }
      const display = (finalTranscript || interim).trim();
      if (display) {
        displayStatus.textContent = display;
      }
    };

    recognition.onerror = (event) => {
      isListening = false;
      btnVoice.classList.remove('listening');
      displayStatus.classList.remove('listening');
      if (event.error === 'not-allowed') {
        showToast('請允許麥克風權限以使用語音記帳', false);
      } else if (event.error !== 'aborted') {
        showToast('聽唔清楚，請再講一次或按空白格打字', false);
      }
      renderDisplay();
    };

    recognition.onend = () => {
      isListening = false;
      btnVoice.classList.remove('listening');
      displayStatus.classList.remove('listening');
      const text = finalTranscript.trim();
      if (text) {
        handleNaturalLanguage(text);
      } else {
        renderDisplay();
      }
    };

    try {
      recognition.start();
    } catch {
      isListening = false;
      btnVoice.classList.remove('listening');
    }
  }

  // Drawers
  function openDrawer(title, htmlContent) {
    drawerTitle.textContent = title;
    drawerBody.innerHTML = htmlContent;
    drawerBackdrop.classList.remove('hidden');
  }

  function closeDrawer() {
    drawerBackdrop.classList.add('hidden');
  }

  function formatDateTime(ts) {
    const d = new Date(ts);
    const pad = (n) => String(n).padStart(2, '0');
    return `${d.getMonth() + 1}/${d.getDate()} ${pad(d.getHours())}:${pad(d.getMinutes())}`;
  }

  function openLogDrawer() {
    playClick(640);
    if (state.transactions.length === 0) {
      openDrawer('流水帳 (L)', '<div class="empty-state">暫時未有任何記帳紀錄。<br/>按左下角綠掣 <strong>S</strong> 講一句試下！</div>');
      return;
    }

    const itemsHtml = state.transactions
      .map((tx) => {
        const isInc = tx.signedAmount >= 0;
        const sign = isInc ? '+' : '-';
        return `
          <div class="tx-item" data-id="${tx.id}">
            <div class="tx-left">
              <div class="tx-note">${escapeHtml(tx.note)}</div>
              <div class="tx-meta">
                <span class="tx-cat">${escapeHtml(tx.category || '其他')}</span>
                <span>${formatDateTime(tx.timestamp)}</span>
              </div>
            </div>
            <div class="tx-right">
              <span class="tx-amount ${isInc ? 'income' : 'expense'}">${sign}$${formatNumber(Math.abs(tx.signedAmount))}</span>
              <button type="button" class="tx-del" data-del-id="${tx.id}" aria-label="刪除">✕</button>
            </div>
          </div>
        `;
      })
      .join('');

    openDrawer(`流水帳 · 共 ${state.transactions.length} 筆`, `<div class="tx-list">${itemsHtml}</div>`);

    drawerBody.querySelectorAll('[data-del-id]').forEach((btn) => {
      btn.addEventListener('click', () => {
        const id = btn.dataset.delId;
        state.transactions = state.transactions.filter((t) => t.id !== id);
        saveState();
        renderDisplay(true);
        openLogDrawer();
      });
    });
  }

  function openAdjustDrawer() {
    playClick(640);
    const current = getTotalAsset();
    openDrawer(
      '對數 / 校正總資產 (A)',
      `
      <p class="modal-desc">
        目前顯示總資產為 <strong>$${formatNumber(current)}</strong>。輸入你真實戶口總資產，系統會自動補一筆差額紀錄。
      </p>
      <form id="adjForm">
        <label class="field-label" for="adjInput">真實總資產 (HK$)</label>
        <input type="number" step="any" inputmode="decimal" id="adjInput" class="modal-input" value="${current}" required />
        <button type="submit" class="modal-btn modal-btn-green">確認校正</button>
      </form>
      `
    );

    const form = document.getElementById('adjForm');
    const input = document.getElementById('adjInput');
    input.focus();
    input.select();

    form.addEventListener('submit', (e) => {
      e.preventDefault();
      const target = parseFloat(input.value);
      if (isNaN(target)) return;
      const diff = Math.round((target - getTotalAsset()) * 100) / 100;
      if (diff === 0) {
        closeDrawer();
        showToast('金額完全一致，無需校正', false);
        return;
      }
      addTransaction({
        type: 'adjust',
        amount: Math.abs(diff),
        signedAmount: diff,
        note: '對數校正',
        category: '校正'
      });
      closeDrawer();
    });
  }

  function openStatDrawer() {
    playClick(640);
    const m = getMonthlySummary();
    const cats = Object.entries(m.byCategory).sort((a, b) => b[1] - a[1]);
    const maxVal = cats.length > 0 ? cats[0][1] : 1;

    const barsHtml = cats.length
      ? cats
          .map(([cat, val]) => {
            const pct = Math.max(6, Math.round((val / maxVal) * 100));
            return `
              <div class="cat-bar-row">
                <div class="cat-bar-head">
                  <span>${escapeHtml(cat)}</span>
                  <span>$${formatNumber(val)}</span>
                </div>
                <div class="cat-bar-track">
                  <div class="cat-bar-fill" style="width:${pct}%"></div>
                </div>
              </div>
            `;
          })
          .join('')
      : '<div class="empty-state">本月未有支出分類數據</div>';

    openDrawer(
      '本月收支統計 (S)',
      `
      <div class="stat-grid">
        <div class="stat-card">
          <div class="stat-label">本月總支出 (OUT)</div>
          <div class="stat-val" style="color:#d94418;">-$${formatNumber(m.expense)}</div>
        </div>
        <div class="stat-card">
          <div class="stat-label">本月總收入 (IN)</div>
          <div class="stat-val" style="color:#218c32;">+$${formatNumber(m.income)}</div>
        </div>
      </div>
      <div class="field-label">本月支出分類</div>
      ${barsHtml}
      `
    );
  }

  function openSettingsDrawer() {
    playClick(640);
    openDrawer(
      '設定與備份',
      `
      <div class="settings-stack">
        <div class="setting-row">
          <span>按鍵聲效</span>
          <button type="button" class="chip ${state.soundEnabled ? 'active' : ''}" id="toggleSoundBtn">
            ${state.soundEnabled ? '已開啟' : '已靜音'}
          </button>
        </div>
        <button type="button" class="modal-btn modal-btn-black" id="exportCsvBtn">匯出 CSV 紀錄</button>
        <button type="button" class="modal-btn modal-btn-orange" id="resetAllBtn">重設所有資料與初始資產</button>
      </div>
      `
    );

    document.getElementById('toggleSoundBtn').addEventListener('click', () => {
      state.soundEnabled = !state.soundEnabled;
      saveState();
      openSettingsDrawer();
    });

    document.getElementById('exportCsvBtn').addEventListener('click', () => {
      const header = '日期時間,類型,分類,金額,備註\n';
      const rows = state.transactions
        .map((tx) => {
          const dt = new Date(tx.timestamp).toISOString();
          const noteEsc = `"${String(tx.note).replace(/"/g, '""')}"`;
          return `${dt},${tx.type},${tx.category},${tx.signedAmount},${noteEsc}`;
        })
        .join('\n');
      const blob = new Blob(['\uFEFF' + header + rows], { type: 'text/csv;charset=utf-8;' });
      const url = URL.createObjectURL(blob);
      const a = document.createElement('a');
      a.href = url;
      a.download = `ledger-${new Date().toISOString().slice(0, 10)}.csv`;
      a.click();
      URL.revokeObjectURL(url);
      showToast('已匯出 CSV 檔案', false);
    });

    document.getElementById('resetAllBtn').addEventListener('click', () => {
      if (confirm('確定要清除所有紀錄並重新設定初始總資產？')) {
        state = { ...DEFAULT_STATE };
        saveState();
        closeDrawer();
        showOnboarding();
      }
    });
  }

  function escapeHtml(str) {
    return String(str)
      .replace(/&/g, '&amp;')
      .replace(/</g, '&lt;')
      .replace(/>/g, '&gt;')
      .replace(/"/g, '&quot;');
  }

  function showOnboarding() {
    onboardingModal.classList.remove('hidden');
    setTimeout(() => initAssetInput.focus(), 100);
  }

  // Event bindings
  onboardingForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = parseFloat(initAssetInput.value);
    if (isNaN(val)) return;
    state.initialAsset = Math.round(val * 100) / 100;
    state.initialized = true;
    saveState();
    onboardingModal.classList.add('hidden');
    playClick(760);
    renderDisplay(true);
    showToast(`總資產已設為 $${formatNumber(state.initialAsset)}`, false);
  });

  nlForm.addEventListener('submit', (e) => {
    e.preventDefault();
    const val = nlInput.value.trim();
    if (!val) return;
    if (handleNaturalLanguage(val)) {
      nlInput.value = '';
      closeNlBar();
    }
  });

  nlClose.addEventListener('click', closeNlBar);
  displayArea.addEventListener('click', openNlBar);
  btnTypeTrigger.addEventListener('click', openNlBar);

  btnLog.addEventListener('click', openLogDrawer);
  btnAdj.addEventListener('click', openAdjustDrawer);
  btnStat.addEventListener('click', openStatDrawer);
  btnModeToggle.addEventListener('click', () => {
    playClick(640);
    keypadMode = keypadMode === 'expense' ? 'income' : 'expense';
    renderDisplay();
  });

  btnVoice.addEventListener('click', toggleVoice);
  btnUndo.addEventListener('click', undoOrClear);
  toastUndo.addEventListener('click', () => {
    toast.classList.remove('show');
    keypadExpr = '';
    undoOrClear();
  });

  keypad.addEventListener('click', handleKeypadClick);

  // Ensure reliable instant 20% darken feedback on iOS Safari & mobile touch
  keypad.addEventListener('pointerdown', (e) => {
    const btn = e.target.closest('button.cell-key, button.circle-btn');
    if (btn) btn.classList.add('is-pressed');
  });
  const clearPressed = () => {
    keypad.querySelectorAll('.is-pressed').forEach((el) => el.classList.remove('is-pressed'));
  };
  keypad.addEventListener('pointerup', clearPressed);
  keypad.addEventListener('pointercancel', clearPressed);
  keypad.addEventListener('pointerleave', clearPressed);

  drawerClose.addEventListener('click', closeDrawer);
  drawerSettingsBtn.addEventListener('click', openSettingsDrawer);
  drawerBackdrop.addEventListener('click', (e) => {
    if (e.target === drawerBackdrop) closeDrawer();
  });

  // Boot
  renderDisplay();
  if (!state.initialized) {
    showOnboarding();
  }
})();
