// 助理的知識庫。以關鍵字比對，不是生成式 AI。
// 由上往下比對，因此緊急與醫療問題必須排在制度問題之前。

export interface Answer {
  kind: 'info' | 'medical' | 'urgent' | 'unknown';
  paragraphs: string[];
  steps?: string[];
  source?: { name: string; url: string; verifiedAt: string };
}

const VERIFIED_AT = '2026-12-30';
const applySource = {
  name: '衛福部長照專區：申請長照服務',
  url: 'https://1966.gov.tw/LTC/cp-6533-70777-207.html',
  verifiedAt: VERIFIED_AT,
};
const eligibilitySource = {
  name: '衛福部長照專區：我想申請長照',
  url: 'https://1966.gov.tw/LTC/fp-4495-48857-201.html',
  verifiedAt: VERIFIED_AT,
};

// 「中風」可能是正在發生的急症，也可能是在問中風後的長照。
// 預設當作緊急，只有明確在問制度、而且沒有「突然」「好像」等跡象時才往下比對。
const STROKE = /中風/;
const STROKE_NOW = /突然|忽然|剛剛|剛才|正在|現在中風|好像|疑似|是不是中風|嘴歪|臉歪|嘴角|手腳無力|半邊/;
const ASKS_SERVICE = /長照|申請|補助|資格|服務|復健|喘息|居家|日照|日間|輔具|接送|1966/;
const STROKE_NOTE = '如果是現在突然臉歪、手腳無力或說話不清，請立刻撥打 119。';

const urgent: Answer = {
  kind: 'urgent',
  paragraphs: ['這可能是緊急狀況，請立刻撥打 119。', '助理無法判斷病情。'],
};

const entries: { pattern: RegExp; answer: Answer }[] = [
  {
    pattern: /昏倒|昏迷|沒有呼吸|呼吸困難|喘不過氣|胸痛|叫不醒|大量出血|噎到|抽搐/,
    answer: urgent,
  },
  {
    pattern: /吃什麼藥|吃藥|藥量|劑量|停藥|加藥|換藥|症狀|診斷|血壓|血糖|發燒|副作用|疼痛/,
    answer: {
      kind: 'medical',
      paragraphs: [
        '這個問題需要專業判斷，助理不能回答。請聯絡醫師或藥師。',
        '你可以把問題記在行事曆的回診行程，看診時會出現在回診摘要。',
      ],
    },
  },
  {
    pattern: /喘息|休息|好累|替手/,
    answer: {
      kind: 'info',
      paragraphs: [
        '喘息服務是讓主要照顧者休息時，由專業人員暫時接手照顧的服務。',
        '需要先經長照需要等級評估。可以撥打 1966，或詢問負責的個案管理員。額度以照管中心核定為準。',
        '已經核定的話，可以到「安排喘息」找機構、把日期放進家庭行事曆，並列印交接單。',
      ],
      source: applySource,
    },
  },
  {
    pattern: /資格|誰可以|條件|幾歲|符合/,
    answer: {
      kind: 'info',
      paragraphs: [
        '經評估為長照需要等級第 2 級以上，並符合身分條件者可以申請，例如 65 歲以上長者、55 歲以上原住民、失能的身心障礙者、失智症者。',
        '2026 年起失智症的年齡條件已放寬。實際資格由照管中心評估。',
      ],
      source: eligibilitySource,
    },
  },
  {
    pattern: /申請|怎麼開始|流程|1966|補助/,
    answer: {
      kind: 'info',
      paragraphs: ['打電話前，先準備長輩的姓名、身分證字號、年齡、居住地址，以及聯絡人的姓名和電話。'],
      steps: [
        '撥打 1966、聯絡當地照管中心，或線上申請。住院中可找醫院的出院準備小組。',
        '照管專員到府評估，確認長照需要等級。',
        '和個案管理員一起擬定照顧計畫。',
        '由特約單位開始提供服務。',
      ],
      source: applySource,
    },
  },
  {
    pattern: /哪些|種類|類型|居家|日照|日間|輔具|接送|服務/,
    answer: {
      kind: 'info',
      paragraphs: [
        '常見的長照服務有居家服務、日間照顧、專業服務、交通接送、輔具與居家無障礙改善，以及喘息服務。',
        '可以到「長照資源」依縣市與類別查看機構。',
      ],
      source: applySource,
    },
  },
];

export function answerQuestion(question: string): Answer {
  const isStroke = STROKE.test(question);
  if (isStroke && (STROKE_NOW.test(question) || !ASKS_SERVICE.test(question))) return urgent;
  const answer = entries.find((e) => e.pattern.test(question))?.answer ?? {
    kind: 'unknown' as const,
    paragraphs: ['知識庫裡沒有這個問題的答案。', '長照制度問題可以撥打 1966，健康問題請聯絡醫師。'],
  };
  return isStroke && answer.kind !== 'urgent'
    ? { ...answer, paragraphs: [...answer.paragraphs, STROKE_NOTE] }
    : answer;
}
