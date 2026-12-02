export const DEMO = `载荷组,重复序号,伸长量 (mm),拉力 (N)
A,1,5.0,1.02
A,2,5.1,1.04
A,3,4.9,0.99
B,1,10.0,2.00
B,2,10.1,2.04
B,3,9.8,1.98
C,1,15.0,3.01
C,2,15.2,3.04
C,3,14.9,2.98
D,1,20.0,4.01
D,2,20.2,4.04
D,3,19.8,3.96
E,1,25.0,5.01
E,2,25.1,5.05
E,3,24.9,4.99
F,1,30.0,6.00
F,2,30.1,6.04
F,3,29.9,5.98
C,2,15.2,3.04
F,4,30.2,待录入`;

export function parseCsv(text) {
  text = text.replace(/^\uFEFF/, '');
  const rows = [];
  let row = [], value = '', state = 'open';
  function endField() {
    row.push(value);
    value = '';
    state = 'open';
  }
  function endRow() {
    endField();
    if (row.some(cell => cell.trim())) rows.push(row);
    row = [];
  }
  for (let index = 0; index < text.length; index++) {
    const char = text[index];
    if (state === 'quoted') {
      if (char === '"' && text[index + 1] === '"') {
        value += '"';
        index++;
      } else if (char === '"') {
        state = 'closed';
      } else {
        value += char;
      }
      continue;
    }
    if (char === ',') {
      endField();
    } else if (char === '\r' || char === '\n') {
      if (char === '\r' && text[index + 1] === '\n') index++;
      endRow();
    } else if (char === '"' && state === 'open' && !value) {
      state = 'quoted';
    } else if (char === '"' || state === 'closed') {
      throw new Error('CSV 引号格式有误，请检查引号是否成对。');
    } else {
      value += char;
    }
  }
  if (state === 'quoted') throw new Error('CSV 中有未闭合的引号。');
  if (value || row.length || state === 'closed') endRow();
  if (rows.length < 2) throw new Error('CSV 需要一行表头和至少一行数据。');
  if (rows[0].length < 2 || rows[0].length > 24 || rows.length > 2001) {
    throw new Error('请使用 2–24 列、最多 2000 条记录的 CSV。');
  }
  if (rows.some(cells => cells.length !== rows[0].length)) {
    throw new Error('各行列数需要与表头一致。空值请保留对应的逗号。');
  }
  return rows;
}

export function numeric(value) {
  const clean = String(value ?? '').trim();
  if (!/^[+-]?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(clean)) return null;
  const number = Number(clean);
  return Number.isFinite(number) ? number : null;
}

export function ntcConfig(project) {
  const { x, y } = project.chart;
  const unit = index => project.columns[index].unit.normalize('NFKC').trim();
  const temperature = unit(x);
  const resistance = unit(y);
  const factor = new Map([['Ω', 1], ['kΩ', 1000], ['MΩ', 1e6]]).get(resistance);
  if (!['°C', 'K'].includes(temperature) || factor === undefined || x === y) return null;
  return {
    offset: temperature === 'K' ? 0 : 273.15,
    factor,
    xFormula: temperature === 'K' ? '1/T' : '1/(t + 273.15)',
    yFormula: factor === 1 ? 'ln(R / 1 Ω)' : `ln(${factor} × R数值)`
  };
}

export function makeProject(name, matrix, source) {
  const [headers, ...records] = matrix;
  const columns = headers.map((header, index) => {
    const match = header.trim().match(/^(.*?)\s*[（(]([^()（）]*)[)）]$/);
    const values = records.map(row => row[index]).filter(value => value.trim());
    const isNumber = values.length > 0 && values.filter(value => numeric(value) !== null).length >= Math.ceil(values.length * 0.7);
    return { name: (match?.[1] ?? header.trim()) || `列 ${index + 1}`, unit: match?.[2] ?? '', kind: isNumber ? 'number' : 'text' };
  });
  const numberColumns = columns.map((column, index) => column.kind === 'number' ? index : -1).filter(index => index >= 0);
  return {
    id: crypto.randomUUID(), name, source, columns,
    rows: records.map((cells, index) => ({ id: index + 1, cells, excluded: false, reason: '' })),
    nextId: records.length + 1, updated: new Date().toISOString(),
    chart: { type: 'scatter', x: numberColumns[0] ?? 0, y: numberColumns[1] ?? 1, group: 0, fit: false, title: '', xLabel: '', yLabel: '', color: '#6554d9' },
    original: { columns: headers, rows: records.map((cells, index) => ({ id: index + 1, cells: [...cells] })) }
  };
}

export function demoProject() {
  const project = makeProject('弹簧拉伸实验', parseCsv(DEMO), '内置模拟数据');
  project.chart.x = 2;
  project.chart.y = 3;
  project.chart.fit = true;
  return project;
}

export function ntcDemoProject() {
  const rows = ['0', '10', '25', '40', '55', '60'].map(t => {
    const resistance = 10 * Math.exp(3400 * (1 / (Number(t) + 273.15) - 1 / 298.15));
    return [t, resistance.toFixed(4)];
  });
  const project = makeProject('NTC 热敏电阻示例', [['温度 (℃)', '电阻 (kΩ)'], ...rows], '内置模拟数据');
  project.description = '由 B = 3400 K、25 ℃ 电阻为 10 kΩ 的模型生成，供复算和检查。';
  project.chart.ntc = true;
  return project;
}

export function restoreProject(report) {
  const p = report?.project;
  const validText = value => typeof value === 'string';
  const validRow = (row, width) => Number.isSafeInteger(row?.id) && row.id > 0 &&
    Array.isArray(row.cells) && row.cells.length === width && row.cells.every(validText);
  const columns = p?.columns;
  const original = p?.original;
  const chart = p?.chart;
  if (report?.schemaVersion !== 1 || !validText(p?.name) || !p.name.trim() ||
      !validText(p.source) || (p.description != null && !validText(p.description)) ||
      !Array.isArray(columns) || columns.length < 2 || columns.length > 24 ||
      !columns.every(col => validText(col?.name) && !!col.name.trim() && validText(col.unit) && ['number', 'text'].includes(col.kind)) ||
      !Array.isArray(p.rows) || p.rows.length > 2000 ||
      !p.rows.every(row => validRow(row, columns.length) && typeof row.excluded === 'boolean' && validText(row.reason)) ||
      new Set(p.rows.map(row => row.id)).size !== p.rows.length ||
      !Number.isSafeInteger(p.nextId) || p.nextId <= Math.max(0, ...p.rows.map(row => row.id)) ||
      !Array.isArray(original?.columns) || original.columns.length < 2 || original.columns.length > columns.length ||
      !original.columns.every(validText) || !Array.isArray(original.rows) || original.rows.length > p.rows.length ||
      !original.rows.every(row => validRow(row, original.columns.length)) ||
      new Set(original.rows.map(row => row.id)).size !== original.rows.length ||
      !['scatter', 'line', 'bar'].includes(chart?.type) ||
      ![chart.x, chart.y, chart.group].every(i => Number.isInteger(i) && i >= 0 && i < columns.length) ||
      ![chart.title, chart.xLabel, chart.yLabel, chart.color].every(validText) ||
      (chart.ntc !== undefined && typeof chart.ntc !== 'boolean') ||
      typeof chart.fit !== 'boolean' || !/^#[0-9a-f]{6}$/i.test(chart.color)) {
    throw new Error('无法恢复项目。请选择本工具导出的有效分析记录 JSON。');
  }
  return { ...p, id: crypto.randomUUID(), updated: new Date().toISOString() };
}

export function inspectRows(project) {
  const seen = new Map();
  const issues = [];
  for (const row of project.rows) {
    if (row.excluded) continue;
    project.columns.forEach((column, index) => {
      const value = row.cells[index];
      if (!value.trim()) {
        issues.push({ row: row.id, col: index, kind: 'empty', message: `${column.name}为空` });
      } else if (column.kind === 'number' && numeric(value) === null) {
        issues.push({ row: row.id, col: index, kind: 'number', message: `${column.name}不是有效数字` });
      }
    });
    const fingerprint = JSON.stringify(row.cells.map((cell, index) => {
      const value = cell.trim();
      return project.columns[index].kind === 'number' ? numeric(value) ?? value : value;
    }));
    if (seen.has(fingerprint)) {
      issues.push({ row: row.id, col: 0, kind: 'duplicate', message: `与 #${seen.get(fingerprint)} 完全重复` });
    } else {
      seen.set(fingerprint, row.id);
    }
  }
  return issues;
}

export function fitLine(points) {
  if (points.length < 2) return null;
  const count = points.length;
  const mx = points.reduce((sum, point) => sum + point.x / count, 0);
  const my = points.reduce((sum, point) => sum + point.y / count, 0);
  let xx = 0, xy = 0, yy = 0;
  for (const { x, y } of points) {
    xx += (x - mx) ** 2;
    xy += (x - mx) * (y - my);
    yy += (y - my) ** 2;
  }
  if (!xx || !Number.isFinite(xx + Math.abs(xy) + yy)) return null;
  const slope = xy / xx;
  const intercept = my - slope * mx;
  const predict = x => my + slope * (x - mx);
  const sse = points.reduce((sum, point) => sum + (point.y - predict(point.x)) ** 2, 0);
  if (![slope, intercept, sse].every(Number.isFinite)) return null;
  const r2 = yy ? 1 - sse / yy : null;
  return { slope, intercept, r2, predict };
}

export function analyze(project) {
  const { x, y, group, type, fit, ntc } = project.chart;
  const transform = type === 'scatter' && ntc ? ntcConfig(project) : null;
  const issues = inspectRows(project);
  const points = [];
  const groups = new Map();
  const omitted = [];
  for (const row of project.rows) {
    const rawX = type === 'bar' ? row.cells[x].trim() : numeric(row.cells[x]);
    const rawY = numeric(row.cells[y]);
    let xv = rawX, yv = rawY;
    if (transform && !row.excluded) {
      const kelvin = rawX === null ? null : rawX + transform.offset;
      xv = kelvin > 0 && Number.isFinite(1 / kelvin) ? 1 / kelvin : null;
      yv = rawY > 0 ? Math.log(rawY) + Math.log(transform.factor) : null;
      if (rawX !== null && xv === null) issues.push({ row: row.id, col: x, kind: 'domain', message: '该温度无法换算为有效的 1/T，请检查绝对温度是否大于零' });
      if (rawY !== null && yv === null) issues.push({ row: row.id, col: y, kind: 'domain', message: '电阻必须大于零才能取自然对数' });
    }
    if (row.excluded || xv === null || xv === '' || yv === null) {
      omitted.push(row.id);
      continue;
    }
    points.push({ x: xv, y: yv, ids: [row.id] });
    const label = row.cells[group].trim();
    if (label) {
      if (!groups.has(label)) groups.set(label, []);
      groups.get(label).push({ value: yv, id: row.id });
    }
  }
  const summarize = map => Array.from(map, ([label, data]) => {
    const mean = data.reduce((sum, entry) => sum + entry.value / data.length, 0);
    const sd = data.length < 2 ? null : Math.sqrt(data.reduce((sum, entry) => sum + (entry.value - mean) ** 2 / (data.length - 1), 0));
    return { label, mean, sd, ids: data.map(entry => entry.id) };
  });
  let plot = points;
  if (type === 'bar') {
    const bars = new Map();
    for (const point of points) {
      if (!bars.has(point.x)) bars.set(point.x, []);
      bars.get(point.x).push({ value: point.y, id: point.ids[0] });
    }
    plot = summarize(bars).map(({ label, mean, ids }) => ({ x: label, y: mean, ids }));
  } else if (type === 'line') {
    plot = [...points].sort((a, b) => a.x - b.x);
  }
  return { issues, points, plot, omitted, transform, groups: summarize(groups), regression: type === 'scatter' && (fit || transform) ? fitLine(points) : null };
}

export function columnLabel(column) {
  return column.unit ? `${column.name} (${column.unit})` : column.name;
}

export function csvString(matrix) {
  return '\uFEFF' + matrix.map(row => row.map(value => {
    const text = String(value ?? '');
    return /[",\r\n]/.test(text) ? '"' + text.replaceAll('"', '""') + '"' : text;
  }).join(',')).join('\r\n');
}
