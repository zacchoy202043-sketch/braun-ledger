/**
 * Cantonese / Chinese / English Natural Language Transaction Parser
 * Runs 100% locally in the browser with zero external API dependencies.
 */
(function (root, factory) {
  if (typeof module === 'object' && module.exports) {
    module.exports = factory();
  } else {
    root.LedgerParser = factory();
  }
})(typeof self !== 'undefined' ? self : this, function () {
  const INCOME_KEYWORDS = [
    '收返', '收到', '收咗', '收左', '收入', '收',
    '出糧', '人工', '薪金', '月薪', '底薪', '花紅', '獎金', '佣金',
    '賺咗', '賺左', '賺到', '賺', '派息', '股息', '利息',
    '入帳', '入賬', '入數', '轉入', '退款', '退返', '退回', '回贈', 'rebate',
    '利是', '紅包', '還返', '還錢俾我', '俾返我', '比返我',
    'income', 'salary', 'received', 'earned', 'refund', 'bonus'
  ];

  const EXPENSE_KEYWORDS = [
    '用咗', '用左', '洗咗', '洗左', '使咗', '使左', '花咗', '花左',
    '俾咗', '比咗', '俾左', '比左', '付咗', '付左', '扣咗', '扣左',
    '買咗', '買左', '買', '食咗', '食左', '食', '飲', '搭', '坐',
    '交租', '交費', '交', '支出', '消費', '出街',
    'spent', 'paid', 'bought', 'cost', 'expense'
  ];

  const CATEGORY_RULES = [
    {
      name: '飲食',
      keywords: [
        '食', '飯', '茶', '咖啡', 'coffee', '拉麵', '壽司', '火鍋', '打邊爐', '外賣',
        '早餐', '午餐', '晚餐', '宵夜', '下午茶', '飲', '奶茶', '麵包', '蛋糕', '甜品',
        '麥當勞', 'm記', '譚仔', '大家樂', '大快活', '美心', '酒樓', '點心', '餐廳', 'food', 'lunch', 'dinner', 'breakfast'
      ]
    },
    {
      name: '交通',
      keywords: [
        '搭車', '車費', '地鐵', 'mtr', '巴士', '小巴', '的士', 'taxi', 'uber', '船',
        '八達通', '入油', '泊車', '隧道', '高鐵', '機票', 'transport', 'bus', 'train'
      ]
    },
    {
      name: '購物',
      keywords: [
        '買', '衫', '褲', '鞋', '袋', '淘寶', 'amazon', '超市', '惠康', '百佳', 'hktvmall',
        '7仔', '便利店', '日用品', '護膚', '化妝', '電子', 'apple', 'shopping'
      ]
    },
    {
      name: '娛樂',
      keywords: [
        '戲', '電影', 'concert', '演唱會', 'game', '打機', '課金', 'netflix', 'spotify',
        'youtube', '旅行', '唱k', '酒吧', '飲酒', '展覽', '健身', 'gym', 'play'
      ]
    },
    {
      name: '居住',
      keywords: [
        '租', '交租', '水費', '電費', '煤氣', '管理費', '寬頻', '電話費', '月費', '保險', 'rent', 'bill'
      ]
    },
    {
      name: '醫療',
      keywords: [
        '醫生', '睇醫生', '診所', '藥', '牙醫', '體檢', '醫院', 'doctor', 'medical'
      ]
    },
    {
      name: '薪金',
      keywords: [
        '出糧', '人工', '薪金', '月薪', '花紅', '獎金', '佣金', 'salary', 'bonus'
      ]
    },
    {
      name: '投資',
      keywords: [
        '股', '派息', '股息', '利息', '基金', 'crypto', '幣', '投資', 'dividend'
      ]
    }
  ];

  const CN_DIGITS = {
    '零': 0, '〇': 0,
    '一': 1, '壹': 1,
    '二': 2, '兩': 2, '两': 2, '貳': 2,
    '三': 3, '叁': 3,
    '四': 4, '肆': 4,
    '五': 5, '伍': 5,
    '六': 6, '陸': 6,
    '七': 7, '柒': 7,
    '八': 8, '捌': 8,
    '九': 9, '玖': 9
  };

  const CN_UNITS = {
    '十': 10, '拾': 10,
    '百': 100, '佰': 100,
    '千': 1000, '仟': 1000,
    '萬': 10000, '万': 10000
  };

  /**
   * Parse Hong Kong Cantonese slang or standard Chinese numerals into a number.
   * Examples:
   * - "舊半" -> 150
   * - "三舊水" / "三舊" -> 300
   * - "一舊" -> 100
   * - "五草" -> 50
   * - "一皮" -> 10000, "半皮" -> 5000, "兩皮半" -> 25000
   * - "四十五" -> 45, "兩百五" -> 250, "三千二" -> 3200
   */
  function parseChineseNumber(str) {
    if (!str) return null;

    // 1. Cantonese slang: 皮 (10,000), 舊/嚿 (100), 草 (10)
    const slangPatterns = [
      { regex: /^半皮/, value: 5000 },
      { regex: /^([一二兩两三四五六七八九十]+)皮半/, unit: 10000, half: true },
      { regex: /^([一二兩两三四五六七八九十]+)皮/, unit: 10000, half: false },
      { regex: /^舊半|^嚿半/, value: 150 },
      { regex: /^([一二兩两三四五六七八九])(?:舊|嚿)半/, unit: 100, half: true },
      { regex: /^([一二兩两三四五六七八九])(?:舊|嚿)水?/, unit: 100, half: false },
      { regex: /^([一二兩两三四五六七八九])草/, unit: 10, half: false }
    ];

    for (const p of slangPatterns) {
      const m = str.match(p.regex);
      if (m) {
        if (p.value !== undefined) return p.value;
        const base = parseStandardChinese(m[1]);
        if (base !== null) {
          return base * p.unit + (p.half ? p.unit / 2 : 0);
        }
      }
    }

    // 2. Spoken shorthand with 半 at the end: e.g. 兩千半 -> 2500, 三百半 -> 350, 兩蚊半 -> 2.5
    const halfMatch = str.match(/^([零〇一壹二兩两貳三叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬万]+)([百佰千仟萬万])半$/);
    if (halfMatch) {
      const mainVal = parseStandardChinese(halfMatch[1] + halfMatch[2]);
      const unitVal = CN_UNITS[halfMatch[2]];
      if (mainVal !== null && unitVal) {
        return mainVal + unitVal / 2;
      }
    }

    return parseStandardChinese(str);
  }

  function parseStandardChinese(str) {
    let total = 0;
    let section = 0;
    let currentNum = 0;
    let lastUnit = 1;
    let hasDigit = false;

    for (let i = 0; i < str.length; i++) {
      const ch = str[i];
      if (CN_DIGITS[ch] !== undefined) {
        currentNum = CN_DIGITS[ch];
        hasDigit = true;
      } else if (CN_UNITS[ch] !== undefined) {
        const unit = CN_UNITS[ch];
        hasDigit = true;
        if (unit === 10000) {
          section = (section + currentNum) || 1;
          total += section * 10000;
          section = 0;
          currentNum = 0;
          lastUnit = 10000;
        } else {
          if (currentNum === 0 && unit === 10 && section === 0 && total === 0) {
            currentNum = 1;
          }
          section += currentNum * unit;
          currentNum = 0;
          lastUnit = unit;
        }
      } else {
        return null;
      }
    }

    if (!hasDigit) return null;

    // Spoken shorthand: "兩百五" -> 250, "三千二" -> 3200, "一萬五" -> 15000
    if (currentNum > 0 && lastUnit >= 100 && str.length >= 2) {
      const prevChar = str[str.length - 2];
      if (CN_UNITS[prevChar] >= 100) {
        section += currentNum * (lastUnit / 10);
        currentNum = 0;
      }
    }

    return total + section + currentNum;
  }

  function extractAmountAndSpan(rawText) {
    const text = rawText.trim();

    // 1. Arabic number with optional k/w/萬 suffix, currency sign, commas
    // e.g. "+500", "-$1,250.50", "68蚊", "1.5k", "2.5萬"
    const arabicRegex = /([+-])?\s*(?:HK\$|\$|港幣)?\s*(\d{1,3}(?:,\d{3})+|\d+)(?:\.(\d+))?\s*(k|K|萬|万|蚊|元|蚊雞|蚊紙|塊|dollars?)?/g;
    let bestMatch = null;
    let m;
    while ((m = arabicRegex.exec(text)) !== null) {
      const sign = m[1] || null;
      const intPart = m[2].replace(/,/g, '');
      const decPart = m[3] ? '.' + m[3] : '';
      let value = parseFloat(intPart + decPart);
      const suffix = m[4] || '';
      if (suffix === 'k' || suffix === 'K') value *= 1000;
      if (suffix === '萬' || suffix === '万') value *= 10000;

      if (!isNaN(value) && value > 0) {
        bestMatch = {
          amount: Math.round(value * 100) / 100,
          explicitSign: sign,
          raw: m[0],
          index: m.index
        };
        break;
      }
    }
    if (bestMatch) return bestMatch;

    // 2. Cantonese slang or Chinese numerals
    const cnRegex = /([+-])?\s*(半皮|[一二兩两三四五六七八九十]+皮半?|(?:[一二兩两三四五六七八九])?(?:舊|嚿)半|[一二兩两三四五六七八九](?:舊|嚿)水?|[一二兩两三四五六七八九]草|[零〇一壹二兩两貳三叁四肆五伍六陸七柒八捌九玖十拾百佰千仟萬万]+(?:半)?)\s*(蚊雞|蚊紙|蚊半|蚊|元|塊)?/;
    const cm = text.match(cnRegex);
    if (cm) {
      let val = parseChineseNumber(cm[2]);
      if (val !== null && val > 0) {
        if (cm[3] === '蚊半') val += 0.5;
        return {
          amount: Math.round(val * 100) / 100,
          explicitSign: cm[1] || null,
          raw: cm[0],
          index: cm.index
        };
      }
    }

    return null;
  }

  function detectType(text, explicitSign) {
    if (explicitSign === '+') return 'income';
    if (explicitSign === '-') return 'expense';

    const lower = text.toLowerCase();

    // Check explicit income keywords first (longer matches first)
    for (const kw of INCOME_KEYWORDS) {
      if (lower.includes(kw)) {
        return 'income';
      }
    }

    for (const kw of EXPENSE_KEYWORDS) {
      if (lower.includes(kw)) {
        return 'expense';
      }
    }

    // Default to expense since most quick logs are spending
    return 'expense';
  }

  function detectCategory(text, type) {
    const lower = text.toLowerCase();
    for (const rule of CATEGORY_RULES) {
      for (const kw of rule.keywords) {
        if (lower.includes(kw)) {
          return rule.name;
        }
      }
    }
    return type === 'income' ? '收入' : '其他';
  }

  function extractNote(text, matchedRaw, type) {
    let note = text.replace(matchedRaw, ' ');
    // Strip common filler verbs so the note stays clean & readable
    const fillers = [
      '用咗', '用左', '洗咗', '洗左', '使咗', '使左', '花咗', '花左',
      '俾咗', '比咗', '俾左', '比左', '付咗', '付左', '扣咗', '扣左',
      '收咗', '收左', '收到', '收返', '賺咗', '賺左', '賺到',
      '我今日', '今日', '頭先', '啱啱', '剛才', '一共', '總共', '大概', '大約',
      '蚊雞', '蚊紙', '港幣', 'HKD', 'hkd'
    ];
    for (const f of fillers) {
      note = note.split(f).join(' ');
    }
    note = note.replace(/[，。！？,!?]+/g, ' ').replace(/\s+/g, ' ').trim();
    if (!note) {
      return type === 'income' ? '收入' : '支出';
    }
    return note.slice(0, 24);
  }

  function parse(input) {
    if (!input || typeof input !== 'string') {
      return { ok: false, error: '請輸入內容' };
    }
    const trimmed = input.trim();
    if (!trimmed) {
      return { ok: false, error: '請輸入內容' };
    }

    const found = extractAmountAndSpan(trimmed);
    if (!found || !found.amount || found.amount <= 0) {
      return { ok: false, error: '搵唔到金額，試下講「食飯 68」或「收 200」' };
    }

    const type = detectType(trimmed, found.explicitSign);
    const category = detectCategory(trimmed, type);
    const note = extractNote(trimmed, found.raw, type);

    return {
      ok: true,
      type, // 'expense' | 'income'
      amount: found.amount,
      signedAmount: type === 'income' ? found.amount : -found.amount,
      note,
      category,
      raw: trimmed
    };
  }

  return {
    parse,
    parseChineseNumber
  };
});
