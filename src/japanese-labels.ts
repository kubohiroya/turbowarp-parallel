/** Chosen here because `Scratch.translate.setup` replaces the texts of other extensions. */
export const japaneseMenuTexts: Readonly<Record<string, string>> = {
  lend: '貸す', 'hand over': '渡しきる',
  state: '状態', 'progress (%)': '進み（%）', 'time (ms)': '時間（ミリ秒）', result: '結果', error: 'エラー',
  kind: '種類', task: '処理',
  'f64 number': 'f64 数', 'u8 color 0–255': 'u8 色 0〜255'
};

export function isJapanese(translate: {readonly language?: string}): boolean {
  return /^ja\b/iu.test(translate.language ?? '');
}
