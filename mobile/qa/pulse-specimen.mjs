export const content = {
  title: 'Spending', total: '846.20', currency: 'CAD', merchant: 'Sephora', expense: '−30.00 CAD',
  refund: '+90,071,992,547,409.91 CAD', mixed: '退款 Refund 归还',
  french: 'Vérifier les remboursements internationaux', chinese: '查看所有跨境交易退款详情',
};

export function measureDigits(rows) {
  if (rows.map(row => row.text).join('') !== '0123456789' || rows.length !== 10) throw Error('Missing digit');
  const first = rows[0].width;
  if (!Number.isFinite(first) || first <= 0) throw Error('Invalid advance');
  if (rows.some(row => row.width !== first)) throw Error('Unequal advances');
  return first;
}

function validateBox(line, width) {
  const {height, ascender, descender} = line;
  if (!(line.width > 0 && line.width <= width + .5)) throw Error('Horizontal overflow');
  if (!(ascender > 0 && descender >= 0)) throw Error('Invalid metrics');
  if (!(ascender <= height + .5)) throw Error('Invalid baseline');
}

export function validateLine(expected, lines, width) {
  if (lines.map(row => row.text).join('') !== expected) throw Error('Missing or clipped text');
  for (const row of lines) validateBox(row, width);
  return lines[0].y + lines[0].ascender;
}
