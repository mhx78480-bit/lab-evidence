import { analyze, columnLabel, csvString, demoProject, makeProject, ntcConfig, ntcDemoProject, numeric, parseCsv, restoreProject } from './model.mjs';
import { drawChart, format } from './chart.mjs';

const $ = id => document.getElementById(id);
const elements = selector => [...document.querySelectorAll(selector)];
const storageKey = 'lab-evidence-v1';
const escape = value => String(value ?? '').replace(/[&<>"']/g, char => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;'
})[char]);
const chartNames = { scatter: '散点图', line: '折线图', bar: '柱状图' };
const issueNames = { empty: '空值', number: '格式', duplicate: '重复', domain: '变换范围' };
const starter = demoProject();
let state = { projects: [starter], active: starter.id };
let tab = 'chart', version = 'working', selected = [], locations = [], analysis;
let toastTimer, dialogAction, startupMessage;

function toast(message) {
  $('toast').textContent = message;
  $('toast').hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => { $('toast').hidden = true; }, 4600);
}

try {
  const saved = JSON.parse(localStorage.getItem(storageKey) ?? 'null');
  if (saved?.projects?.length && saved.projects.some(project => project.id === saved.active)) state = saved;
} catch {
  startupMessage = '暂时无法读取浏览器记录，已打开示例。';
}

const current = () => state.projects.find(project => project.id === state.active);
function persist() {
  try {
    localStorage.setItem(storageKey, JSON.stringify(state));
  } catch {
    toast('浏览器保存失败，请导出分析记录 JSON 保存当前工作。');
  }
}

function changeProject(project, initialTab = 'chart') {
  if (!state.projects.includes(project)) state.projects.unshift(project);
  state.active = project.id;
  tab = initialTab;
  version = 'working';
  selected = [];
  persist();
  render();
}

function update({ keepTable = false, keepSelection = false } = {}) {
  current().updated = new Date().toISOString();
  if (!keepSelection) selected = [];
  persist();
  render(keepTable);
}

function selectOptions(columns, active) {
  return columns.map((column, index) => `<option value="${index}" ${active === index ? 'selected' : ''}>${escape(columnLabel(column))}</option>`).join('');
}
function links(ids, limit = 12) {
  return ids.slice(0, limit).map(id => `<button class="pill" data-row-link="${id}">#${id}</button>`).join('');
}

function render(keepTable = false) {
  const project = current();
  analysis = analyze(project);
  $('projects').innerHTML = state.projects.map(item => `<button class="project-link" aria-current="${item.id === state.active}" data-project="${escape(item.id)}"><span class="project-icon" aria-hidden="true">▤</span><span>${escape(item.name)}</span></button>`).join('');
  $('crumb').textContent = project.name;
  $('source').textContent = project.source;
  $('project-name').textContent = project.name;
  $('project-description').textContent = project.description ?? (project.source === '内置模拟数据'
    ? '用重复测量记录观察弹簧伸长量与拉力的关系。' : '记录测量值、检查数据问题，并生成实验图表。');
  $('metrics').innerHTML = [
    ['▤', project.rows.length, '记录总数', ''],
    ['✓', analysis.points.length, '纳入当前图表', 'good'],
    ['!', analysis.issues.length, '待检查事项', analysis.issues.length ? 'warn' : 'good']
  ].map(([icon, value, label, tone]) => `<div class="metric"><span class="metric-icon ${tone}" aria-hidden="true">${icon}</span><div><b>${value}</b><small>${label}</small></div></div>`).join('');
  $('issue-count').textContent = analysis.issues.length || '';
  $('issue-count').hidden = !analysis.issues.length;
  elements('[data-tab]').forEach(button => button.setAttribute('aria-current', String(button.dataset.tab === tab)));
  elements('.view').forEach(section => { section.hidden = section.id !== 'panel-' + tab; });
  $('plot-tooltip').hidden = true;
  if (tab === 'chart') renderChart(project);
  if (tab === 'data') {
    if (!keepTable) renderData(project);
    markIssues();
  }
  if (tab === 'quality') renderQuality();
}

function renderChart(project) {
  const { chart } = project;
  elements('[data-chart]').forEach(button => button.setAttribute('aria-pressed', String(button.dataset.chart === chart.type)));
  $('x-col').innerHTML = selectOptions(project.columns, chart.x);
  $('y-col').innerHTML = selectOptions(project.columns, chart.y);
  const transform = analysis.transform;
  const eligible = chart.type === 'scatter' && !!ntcConfig(project);
  $('ntc-controls').hidden = chart.type !== 'scatter';
  $('ntc').checked = !!transform;
  $('ntc').disabled = !eligible;
  $('ntc-hint').textContent = transform ? `X = ${transform.xFormula}，Y = ${transform.yFormula}`
    : eligible ? '将温度与电阻换算后拟合' : 'X 选 ℃ 或 K，Y 选 Ω、kΩ 或 MΩ';
  $('fit').checked = chart.type === 'scatter' && (chart.fit || !!transform);
  $('fit').disabled = chart.type !== 'scatter' || !!transform;
  $('fit-hint').textContent = chart.type === 'scatter' ? '最小二乘法 · 拟合含截距' : '切换至散点图后可用';
  const fit = analysis.regression;
  const fitBox = $('fit-result');
  fitBox.hidden = !$('fit').checked;
  const unitX = project.columns[chart.x].unit;
  const unitY = project.columns[chart.y].unit;
  const slopeUnit = unitX && unitY ? ` ${escape(unitY)}/${escape(unitX)}` : '';
  fitBox.innerHTML = fit
    ? `<strong>y = ${format(fit.slope)}x ${fit.intercept < 0 ? '−' : '+'} ${format(Math.abs(fit.intercept))}</strong>${transform ? `B = ${format(fit.slope, 6)} K · 25 ℃ 温度系数 ${format(-100 * fit.slope / 298.15 ** 2, 4)}%/℃` : `斜率 ${format(fit.slope)}${slopeUnit}`} · R² ${format(fit.r2)}`
    : '拟合需要至少两个有效点，且 X 值不能完全相同。';
  $('chart-caption').textContent = chart.type === 'bar' ? '柱高为该 X 分组的 Y 均值 · 点击柱体查来源'
    : `点击图中数据点查来源${chart.type === 'line' ? ' · 按 X 升序连线' : fit ? ' · 虚线为拟合线' : ''}`;
  $('png').disabled = !analysis.plot.length;
  $('chart').setAttribute('aria-label', `${chart.title || chartNames[chart.type]}，纳入 ${analysis.points.length} 条记录`);
  renderProvenance();
  renderSummary(project);
  repaint();
}

function repaint() {
  const wrap = $('chart-wrap');
  if (tab !== 'chart' || !wrap.clientWidth || !analysis) return;
  locations = drawChart($('chart'), wrap.clientWidth, wrap.clientHeight, current(), analysis, selected);
}

function renderProvenance() {
  const box = $('provenance');
  const count = analysis.omitted.length;
  const relevant = selected.length ? selected : analysis.omitted;
  const valid = selected.length ? analysis.points.filter(point => selected.includes(point.ids[0])) : [];
  const residual = valid.length === 1 && analysis.regression ? valid[0].y - analysis.regression.predict(valid[0].x) : null;
  const unit = analysis.transform ? '' : current().columns[current().chart.y].unit;
  box.innerHTML = `<header class="card-header"><h2>数据来源</h2>
    <button class="btn text-btn" data-show="${selected.length ? 'clear' : 'data'}">${selected.length ? '清除选择' : '查看记录 ↗'}</button></header>
    <div class="evidence-body"><p>${selected.length ? '所选结果来自以下记录。' : `纳入 ${analysis.points.length} 条记录，未纳入 ${count} 条。`}</p>
    ${selected.length && residual != null ? `<p>拟合残差 ${format(residual)} ${escape(unit)}</p>` : ''}
    ${relevant.length ? `<div class="row-links" aria-label="${selected.length ? '来源行' : '未纳入的行'}">${links(relevant)}${relevant.length > 12 ? '<span>…</span>' : ''}</div>` : ''}
    <p>${selected.length ? '点击行号定位到工作数据。' : '排除的记录及坐标无效的记录不参与计算。重复提示需人工确认。'}</p></div>`;
}

function renderSummary(project) {
  $('summary').innerHTML = `<header class="card-header"><div><h2>分组统计</h2><p>汇总已纳入图表的 ${analysis.transform ? 'ln(R / 1 Ω)' : escape(columnLabel(project.columns[project.chart.y]))}，标准差采用 n−1。</p></div>
    <label class="group-control">分组列<select id="group-col">${selectOptions(project.columns, project.chart.group)}</select></label></header>
    ${analysis.groups.length ? `<div class="table-scroll"><table><thead><tr><th scope="col">组别</th><th scope="col">样本数</th><th scope="col">均值</th><th scope="col">样本标准差</th><th scope="col">记录来源</th></tr></thead><tbody>
    ${analysis.groups.map((group, index) => `<tr><td>${escape(group.label)}</td><td>${group.ids.length}</td><td>${format(group.mean)}</td><td>${format(group.sd)}</td><td><button class="pill" data-group="${index}">查看 ${group.ids.length} 条 ↗</button></td></tr>`).join('')}
    </tbody></table></div>` : '<p class="empty">当前分组列没有可汇总的数据。</p>'}`;
}

function renderData(project) {
  const raw = version === 'original';
  $('working').setAttribute('aria-pressed', String(!raw));
  $('original').setAttribute('aria-pressed', String(raw));
  $('columns').disabled = raw;
  $('add-row').disabled = raw;
  $('record-note').textContent = raw ? '建表或导入时保留的原始快照，供查阅。' : '排除记录后可随时恢复，原始快照仍可查阅。';
  const rows = raw ? project.original.rows : project.rows;
  const labels = raw ? project.original.columns : project.columns.map(columnLabel);
  const headers = labels.map(label => `<th scope="col">${escape(label)}</th>`).join('');
  const body = rows.map(row => {
    const cells = row.cells.map((cell, index) => raw
      ? `<td>${escape(cell)}</td>`
      : `<td><input data-col="${index}" value="${escape(cell)}" aria-label="记录 ${row.id} · ${escape(labels[index])}" autocomplete="off" spellcheck="false"></td>`).join('');
    return `<tr id="record-${row.id}" data-row="${row.id}" class="${row.excluded ? 'row-excluded' : ''}">
      <td>#${row.id}</td>${cells}${raw ? '' : `<td><button class="row-action" data-exclusion="${row.id}" title="${escape(row.reason)}">${row.excluded ? '恢复纳入' : '排除记录'}</button>${row.excluded ? `<span class="issue-tag" title="${escape(row.reason)}">已排除</span>` : ''}</td>`}</tr>`;
  }).join('');
  $('data-table').innerHTML = rows.length ? `<table><thead><tr><th scope="col">编号</th>${headers}${raw ? '' : '<th scope="col">处理</th>'}</tr></thead><tbody>${body}</tbody></table>` :
    `<p class="empty">${raw ? '新建项目时没有已导入的记录。' : '还没有记录，点击「添加行」开始。'}</p>`;
}

function markIssues() {
  if (version !== 'working') return;
  for (const cell of elements('#data-table .invalid')) {
    cell.classList.remove('invalid');
    cell.querySelector('input')?.removeAttribute('aria-invalid');
  }
  for (const issue of analysis.issues) {
    const input = $('record-' + issue.row)?.querySelector(`[data-col="${issue.col}"]`);
    if (input) {
      input.setAttribute('aria-invalid', 'true');
      input.parentElement.classList.add('invalid');
    }
  }
}

function renderQuality() {
  const project = current();
  const excluded = project.rows.filter(row => row.excluded);
  $('quality').innerHTML = `<header class="card-header"><div><h2>数据检查</h2><p>检查在用记录中的空值、数字格式和完全重复。你可以修改单元格，或填写理由后排除整条记录。</p></div></header>
    ${analysis.issues.length ? `<div class="issue-list">${analysis.issues.map(issue => `<div class="issue-row">
      <div><span class="issue-tag">${issueNames[issue.kind]}</span><strong>#${issue.row}</strong><span>${escape(issue.message)}</span></div>
      <button class="btn btn-outline" data-row-link="${issue.row}" data-target-col="${issue.col}">定位单元格 ↗</button></div>`).join('')}</div>` : '<p class="empty">当前没有待检查事项。</p>'}
    ${excluded.length ? `<div class="issue-list"><h3>已排除的记录</h3>${excluded.map(row => `<div class="issue-row"><div><strong>#${row.id}</strong><span>${escape(row.reason)}</span></div><button class="btn btn-outline" data-exclusion="${row.id}">恢复纳入</button></div>`).join('')}</div>` : ''}`;
}

function focusRecord(id, column = 0) {
  tab = 'data';
  version = 'working';
  render();
  const row = $('record-' + id);
  if (!row) return;
  row.classList.add('row-focus');
  row.scrollIntoView({ block: 'center', inline: 'nearest' });
  row.querySelector(`[data-col="${column}"]`)?.focus({ preventScroll: true });
}

function field(label, name, value = '', extra = '') {
  return `<label>${label}<input name="${name}" value="${escape(value)}" ${extra}></label>`;
}

function dialog(title, content, action, submitLabel = '保存') {
  $('dialog-title').textContent = title;
  $('dialog-content').innerHTML = content;
  $('dialog-submit').textContent = submitLabel;
  $('dialog-submit').hidden = !action;
  $('dialog-error').hidden = true;
  dialogAction = action;
  $('dialog').showModal();
}

$('dialog-form').addEventListener('submit', event => {
  event.preventDefault();
  try {
    dialogAction?.(new FormData(event.currentTarget));
    $('dialog').close();
  } catch (error) {
    $('dialog-error').textContent = error.message;
    $('dialog-error').hidden = false;
  }
});
elements('.dialog-close').forEach(button => button.addEventListener('click', () => $('dialog').close()));

function projectInfo(create = false) {
  const project = current();
  dialog(create ? '新建实验' : '编辑项目信息',
    field('实验名称', 'name', create ? '' : project.name, 'maxlength="60" required') +
    field('实验简介', 'description', create ? '' : project.description ?? $('project-description').textContent, 'maxlength="160"') +
    (create ? '<p>初始提供「自变量」和「测量值」两列，都可在「管理列」中改名和填写单位。</p>' : ''),
    form => {
      const name = form.get('name').trim();
      if (!name) throw new Error('请输入实验名称。');
      if (create) {
        const fresh = makeProject(name, [['自变量', '测量值']], '手动录入');
        fresh.columns.forEach(column => { column.kind = 'number'; });
        fresh.description = form.get('description').trim();
        changeProject(fresh, 'data');
      } else {
        project.name = name;
        project.description = form.get('description').trim();
        update({ keepSelection: true });
      }
    }, create ? '创建实验' : '保存');
}

function editColumns() {
  const project = current();
  const schema = project.columns.map(column => ({ ...column }));
  const cell = (column, index) => `<div class="schema-row">${field('列名', 'name-' + index, column.name, 'maxlength="48" required')}
    ${field('单位', 'unit-' + index, column.unit, 'maxlength="20"')}<label>类型<select name="type-${index}"><option value="number" ${column.kind === 'number' ? 'selected' : ''}>数字</option><option value="text" ${column.kind === 'text' ? 'selected' : ''}>文本</option></select></label></div>`;
  dialog('管理数据列', `<div id="schema-fields">${schema.map(cell).join('')}</div><button type="button" class="btn btn-outline" id="append-col">＋ 新增一列</button>`, form => {
    const columns = schema.map((_, index) => ({
      name: form.get('name-' + index).trim(), unit: form.get('unit-' + index).trim(), kind: form.get('type-' + index)
    }));
    if (columns.some(column => !column.name)) throw new Error('列名不能为空。');
    if (new Set(columns.map(columnLabel)).size !== columns.length) throw new Error('列名和单位组合不能重复。');
    project.columns = columns;
    if (!ntcConfig(project)) project.chart.ntc = false;
    project.rows.forEach(row => { while (row.cells.length < columns.length) row.cells.push(''); });
    update();
  });
  $('append-col').addEventListener('click', () => {
    if (schema.length >= 24) return toast('一个项目最多支持 24 列。');
    const column = { name: `测量量 ${schema.length + 1}`, unit: '', kind: 'number' };
    $('schema-fields').insertAdjacentHTML('beforeend', cell(column, schema.length));
    schema.push(column);
  });
}

function toggleExclusion(id) {
  const row = current().rows.find(item => item.id === id);
  if (!row) return;
  if (row.excluded) {
    row.excluded = false;
    row.reason = '';
    update();
    toast(`记录 #${id} 已恢复纳入。`);
    return;
  }
  const reason = analysis.issues.find(issue => issue.row === id)?.message ?? '';
  dialog(`排除记录 #${id}`, `<p>该行会保留在工作数据中，并从图表和统计中移出。</p>${field('排除理由', 'reason', reason, 'required maxlength="120"')}`, form => {
    const value = form.get('reason').trim();
    if (!value) throw new Error('请填写排除理由。');
    row.excluded = true;
    row.reason = value;
    update();
    toast(`记录 #${id} 已排除。`);
  }, '排除记录');
}

function editStyle() {
  const chart = current().chart;
  dialog('图表样式', field('图表标题', 'title', chart.title, 'maxlength="100"') +
    field('X 轴标签', 'xLabel', chart.xLabel, 'maxlength="65" placeholder="留空使用列名和单位"') +
    field('Y 轴标签', 'yLabel', chart.yLabel, 'maxlength="65" placeholder="留空使用列名和单位"') +
    `<label>数据颜色<input name="color" type="color" value="${escape(chart.color)}"></label>`, form => {
    for (const [key, value] of form) chart[key] = value.trim();
    update({ keepSelection: true });
  });
}

function download(blob, extension, suffix = '') {
  const name = (current().name.replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_').replace(/[. ]+$/g, '') || '实验结果') + suffix;
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = `${name}.${extension}`;
  link.click();
  setTimeout(() => URL.revokeObjectURL(url), 1500);
}

function exportData(type) {
  const project = current();
  if (type === 'png') {
    if (!analysis.plot.length) return toast('当前没有可导出的图表。');
    const canvas = document.createElement('canvas');
    drawChart(canvas, 960, 570, project, analysis, [], true);
    canvas.toBlob(blob => {
      if (!blob) return toast('图表导出失败。');
      download(blob, 'png', '-图表');
      toast('已导出图表 PNG。');
    }, 'image/png');
  } else if (type === 'json') {
    const { regression, groups, omitted, points, issues, transform } = analysis;
    const report = {
      schemaVersion: 1, exportedAt: new Date().toISOString(), project,
      analysis: {
        included: points.map(point => point.ids[0]), omitted, issues, groups,
        transformation: transform && { method: 'ntc', xColumn: project.chart.x, yColumn: project.chart.y, ...transform },
        derivedCoordinates: transform ? points.map(point => ({ row: point.ids[0], x: point.x, y: point.y })) : [],
        regression: regression && { slope: regression.slope, intercept: regression.intercept, r2: regression.r2 },
        residuals: regression ? points.map(point => ({ row: point.ids[0], residual: point.y - regression.predict(point.x) })) : []
      }
    };
    download(new Blob([JSON.stringify(report, null, 2)], { type: 'application/json' }), 'json', '-分析记录');
    toast('已导出分析记录 JSON。');
  } else {
    const matrix = [project.columns.map(columnLabel), ...project.rows.map(row => row.cells)];
    const safe = matrix.map(row => row.map(value => /^[\s\uFEFF]*[=+@-]/.test(value) && numeric(value) === null ? "'" + value : value));
    download(new Blob([csvString(safe)], { type: 'text/csv;charset=utf-8' }), 'csv', '-工作数据');
    toast('已导出工作数据 CSV。');
  }
}

function openExport() {
  dialog('导出成果', `<div class="dialog-choices">
    <button type="button" class="choice" data-export="png" ${analysis.plot.length ? '' : 'disabled'}>图表 PNG <small>1920 × 1140 像素，可插入报告</small></button>
    <button type="button" class="choice" data-export="csv">工作数据 CSV <small>含所有工作记录，包括已排除行</small></button>
    <button type="button" class="choice" data-export="json">分析记录 JSON <small>含原始快照，可作为项目备份恢复</small></button>
    </div>`, null);
}

$('file').addEventListener('change', async event => {
  const file = event.target.files[0];
  event.target.value = '';
  if (!file) return;
  try {
    if (/\.json$/i.test(file.name)) {
      if (file.size > 10_000_000) throw new Error('JSON 备份文件大小不能超过 10 MB。');
      changeProject(restoreProject(JSON.parse(await file.text())));
      toast('项目备份已恢复，原有项目已保留。');
      return;
    }
    if (!/\.csv$/i.test(file.name)) throw new Error('请选择 CSV 数据或分析记录 JSON。');
    if (file.size > 2_000_000) throw new Error('CSV 文件大小不能超过 2 MB。');
    const bytes = await file.arrayBuffer();
    let text;
    try {
      text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    } catch {
      text = new TextDecoder('gb18030', { fatal: true }).decode(bytes);
    }
    const matrix = parseCsv(text);
    const project = makeProject(file.name.replace(/\.csv$/i, '').slice(0, 60) || '导入实验', matrix, 'CSV 导入');
    changeProject(project, 'data');
    toast(`已导入 ${project.rows.length} 条记录。`);
  } catch (error) {
    toast(error.message);
  }
});

function addRow() {
  const project = current();
  if (project.rows.length >= 2000) return toast('一个项目最多支持 2000 条记录。');
  const id = project.nextId++;
  project.rows.push({ id, cells: project.columns.map(() => ''), excluded: false, reason: '' });
  update();
  focusRecord(id);
}

const actions = {
  create: () => projectInfo(true), edit: () => projectInfo(), columns: editColumns, style: editStyle,
  import: () => $('file').click(), export: openExport, png: () => exportData('png'), 'add-row': addRow,
  demo: () => changeProject(demoProject()),
  'ntc-demo': () => changeProject(ntcDemoProject()),
  working: () => { version = 'working'; render(); },
  original: () => { version = 'original'; render(); }
};

document.addEventListener('click', event => {
  const button = event.target.closest('button');
  if (!button || button.disabled) return;
  const data = button.dataset;
  if (actions[button.id]) actions[button.id]();
  else if (data.tab) { tab = data.tab; render(); }
  else if (data.project) changeProject(state.projects.find(project => project.id === data.project));
  else if (data.chart) { current().chart.type = data.chart; update(); }
  else if (data.rowLink) focusRecord(Number(data.rowLink), Number(data.targetCol ?? 0));
  else if (data.exclusion) toggleExclusion(Number(data.exclusion));
  else if (data.group !== undefined) {
    const group = analysis.groups[Number(data.group)];
    dialog(`分组 ${group.label} · ${group.ids.length} 条记录`, `<p>选择编号定位到实验记录。</p><div class="row-links">${links(group.ids, group.ids.length)}</div>`, null);
  } else if (data.show === 'clear') {
    selected = []; renderProvenance(); repaint();
  } else if (data.show === 'data') {
    tab = 'data'; version = 'working'; render();
  } else if (data.export) {
    $('dialog').close();
    exportData(data.export);
  }
});

$('dialog-content').addEventListener('click', event => {
  if (event.target.closest('[data-row-link]')) $('dialog').close();
});

document.addEventListener('change', event => {
  const target = event.target;
  const keys = { 'x-col': 'x', 'y-col': 'y', 'group-col': 'group' };
  if (keys[target.id]) {
    const chart = current().chart;
    const key = keys[target.id];
    chart[key] = Number(target.value);
    if (key === 'x') chart.xLabel = '';
    if (key === 'y') chart.yLabel = '';
    if (!ntcConfig(current())) chart.ntc = false;
    update();
  } else if (target.id === 'ntc') {
    current().chart.ntc = target.checked;
    update();
  } else if (target.id === 'fit') {
    current().chart.fit = target.checked;
    update({ keepSelection: true });
  } else if (target.dataset.col !== undefined) {
    const id = Number(target.closest('[data-row]').dataset.row);
    const row = current().rows.find(item => item.id === id);
    row.cells[Number(target.dataset.col)] = target.value.trim();
    target.value = row.cells[Number(target.dataset.col)];
    update({ keepTable: true });
  }
});

function hitTest(event) {
  const bounds = $('chart').getBoundingClientRect();
  const x = event.clientX - bounds.left, y = event.clientY - bounds.top;
  const distances = locations.map(point => {
    const r = point.rect;
    const inside = r && x >= r.x && x <= r.x + r.width && y >= r.y && y <= r.y + r.height;
    return { point, distance: inside ? 0 : Math.hypot(x - point.px, y - point.py) };
  }).sort((a, b) => a.distance - b.distance);
  const first = distances[0];
  if (!first || first.distance > 12) return null;
  return { x, y, point: first.point, ids: distances.filter(({ point }) => Math.hypot(point.px - first.point.px, point.py - first.point.py) <= 3).flatMap(({ point }) => point.ids) };
}

$('chart').addEventListener('pointermove', event => {
  const hit = hitTest(event);
  const tooltip = $('plot-tooltip');
  tooltip.hidden = !hit;
  $('chart').style.cursor = hit ? 'pointer' : 'default';
  if (!hit) return;
  tooltip.textContent = `${typeof hit.point.x === 'number' ? format(hit.point.x) : hit.point.x} · ${format(hit.point.y)} · ${hit.ids.length} 条记录`;
  tooltip.style.left = Math.max(0, Math.min(hit.x + 12, $('chart-wrap').clientWidth - tooltip.offsetWidth - 4)) + 'px';
  tooltip.style.top = Math.max(0, hit.y - tooltip.offsetHeight - 7) + 'px';
});
$('chart').addEventListener('pointerleave', () => { $('plot-tooltip').hidden = true; });
$('chart').addEventListener('click', event => {
  const hit = hitTest(event);
  if (!hit) return;
  selected = hit.ids;
  renderProvenance();
  repaint();
});
new ResizeObserver(repaint).observe($('chart-wrap'));
persist();
render();
if (startupMessage) toast(startupMessage);
