import {localeTags, type Locale} from './locales';

const labels = {
  debt: ['Debt', '负债', '負債', '負債', 'Dette', 'Deuda'],
  manual_asset: ['Manual asset', '手动资产', '手動資產', '手入力資産', 'Actif manuel', 'Activo manual'],
  brokerage: ['Brokerage', '证券账户', '證券帳戶', '証券口座', 'Courtage', 'Cuenta de inversión'],
  linked_bank: ['Linked bank', '关联银行', '連結銀行', '連携銀行', 'Banque liée', 'Banco vinculado'],
  aggregate: ['Dated total', '历史总值', '歷史總值', '日付別合計', 'Total daté', 'Total fechado'],
  holdings: ['Holdings and cash', '持仓与现金', '持倉與現金', '保有銘柄と現金', 'Positions et liquidités', 'Posiciones y efectivo'],
  stale: ['Out of date', '已过期', '已過期', '古いデータ', 'Périmé', 'Desactualizado'],
  all: ['All dated observations', '所有估值记录', '所有估值紀錄', 'すべての評価記録', 'Toutes les observations datées', 'Todas las observaciones fechadas'],
  historyCurrency: ['History currency', '历史币种', '歷史幣別', '履歴の通貨', 'Devise de l’historique', 'Moneda del historial'],
  date: ['Observation date', '估值日期', '估值日期', '評価日', 'Date de l’observation', 'Fecha de observación'],
  basis: ['Correct the opening position to add its cost basis.', '更正期初持仓以补充成本基础。', '更正期初持倉以補充成本基礎。', '開始時の保有残高を修正して取得原価を追加します。', 'Corrigez la position initiale pour ajouter son coût de base.', 'Corrige la posición inicial para añadir su coste de adquisición.'],
  portfolio: ['Portfolio', '投资组合', '投資組合', 'ポートフォリオ', 'Portefeuille', 'Cartera'],
  files: ['Investment files', '投资文件', '投資檔案', '投資ファイル', 'Fichiers de placement', 'Archivos de inversión'],
  fileHelp: ['Preview holdings and activity or dated valuations before importing. Use a separate CSV for each file.', '导入前，先分别预览持仓与交易或历史估值的 CSV 文件。', '匯入前，先分別預覽持倉與交易或歷史估值的 CSV 檔案。', '保有銘柄と取引、または日付別の評価額を、CSV ファイルごとに確認してから取り込みます。', 'Vérifiez les positions et opérations ou les évaluations datées avant l’importation, un fichier CSV à la fois.', 'Revisa las posiciones y operaciones o las valoraciones fechadas antes de importar cada CSV por separado.'],
  recheck: ['Rebuild the preview to check the new columns.', '请重新生成预览以检查新列。', '請重新產生預覽以檢查新欄位。', 'プレビューを更新して新しい列を確認してください。', 'Recréez l’aperçu pour vérifier les nouvelles colonnes.', 'Vuelve a crear la vista previa para comprobar las columnas nuevas.'],
  quota: ['Quote limit reached. Keep the last price or add a dated value manually.', '报价次数已用完。保留上次价格或手动添加带日期的估值。', '報價次數已用完。保留上次價格或手動新增帶日期的估值。', '価格取得の上限です。前回の価格を使うか、日付付きの評価額を手入力してください。', 'Limite de cotations atteinte. Gardez le dernier prix ou saisissez une valeur datée.', 'Límite de cotizaciones alcanzado. Conserva el último precio o añade un valor con fecha.'],
  quotes: ['Prices and quotes', '价格与行情', '價格與報價', '価格と相場', 'Prix et cotations', 'Precios y cotizaciones'],
} satisfies Record<string, [string, string, string, string, string, string]>;

export function wealthLabel(language: Locale, name: keyof typeof labels) {
  return labels[name][localeTags.indexOf(language)];
}
