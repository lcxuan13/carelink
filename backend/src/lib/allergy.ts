const normalize = (s: string) => s.normalize('NFKC').toLowerCase().replace(/\s+/g, '');
const NONE = /^(無|沒有|否認|未發現|不詳|未知)(已知)?(任何)?(藥物|食物)?(過敏)?(史)?$/;

/**
 * 過敏欄位中與藥名相符的項目。只比對文字，不能辨識同類藥品或商品名，
 * 所以沒有相符不代表安全，畫面上必須說明。
 */
export function matchAllergies(allergies: string | null | undefined, medicationName: string) {
  const name = normalize(medicationName);
  const terms = (allergies ?? '')
    .split(/[、,，;；/／。\s]+/)
    .map((term) => term.trim())
    .filter(Boolean);
  return [...new Set(terms)].filter((term) => {
    if (NONE.test(normalize(term))) return false;
    const word = normalize(term).replace(/^對/, '').replace(/(類|藥物|過敏)+$/, '');
    return word.length >= 2 && (name.includes(word) || (name.length >= 2 && word.includes(name)));
  });
}
