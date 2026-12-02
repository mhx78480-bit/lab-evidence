import { columnLabel } from './model.mjs';

const font = '"Segoe UI", "Microsoft YaHei", "PingFang SC", sans-serif';
export function format(value, precision = 5) {
  return value == null || !Number.isFinite(value) ? '—' : Number(value.toPrecision(precision)).toString();
}

function scale(values, includeZero = false) {
  const largest = Math.max(...values.map(Math.abs), Number.MIN_VALUE);
  const magnitude = 10 ** Math.floor(Math.log10(largest)) || largest;
  const normalized = values.map(value => value / magnitude);
  if (includeZero) normalized.push(0);
  let low = Math.min(...normalized), high = Math.max(...normalized);
  if (low === high) {
    low -= 0.25;
    high += 0.25;
  } else if (!includeZero) {
    const margin = (high - low) * 0.055;
    low -= margin;
    high += margin;
  }
  const range = high - low;
  const exponent = 10 ** Math.floor(Math.log10(range / 4));
  const factor = [1, 2, 2.5, 5, 10].find(step => step * exponent >= range / 5);
  const step = factor * exponent;
  const start = Math.ceil(low / step - 1e-9);
  const end = Math.floor(high / step + 1e-9);
  const ticks = [];
  for (let index = start; index <= end && ticks.length < 10; index++) {
    const scaled = index * step;
    const value = scaled * magnitude;
    if (Number.isFinite(value)) ticks.push({ fraction: (scaled - low) / range, label: format(value) });
  }
  return { place: value => (value / magnitude - low) / range, ticks };
}

function textFit(ctx, value, width) {
  const characters = [...value];
  if (ctx.measureText(value).width <= width) return value;
  while (characters.length && ctx.measureText(characters.join('') + '…').width > width) characters.pop();
  return characters.join('') + '…';
}

export function drawChart(canvas, width, height, project, analysis, selected = [], inExport = false) {
  const ratio = inExport ? 2 : Math.min(devicePixelRatio || 1, 2.5);
  canvas.width = Math.round(width * ratio);
  canvas.height = Math.round(height * ratio);
  const ctx = canvas.getContext('2d');
  ctx.scale(ratio, ratio);
  ctx.fillStyle = '#ffffff';
  ctx.fillRect(0, 0, width, height);
  const { x, y, type, title, xLabel, yLabel, color } = project.chart;
  const horizontal = analysis.transform ? '1/T (K⁻¹)' : xLabel || columnLabel(project.columns[x]);
  const vertical = analysis.transform ? 'ln(R / 1 Ω)' : yLabel || columnLabel(project.columns[y]);
  const heading = title || (analysis.transform ? 'NTC 线性化拟合' : `${project.columns[y].name}与${project.columns[x].name}的关系`);
  ctx.fillStyle = '#27243e';
  ctx.textAlign = 'center';
  ctx.font = `600 14px ${font}`;
  ctx.fillText(textFit(ctx, heading, width - 28), width / 2, 25);
  if (!analysis.plot.length) {
    ctx.font = `13px ${font}`;
    ctx.fillStyle = '#65647a';
    ctx.fillText('当前选列没有可绘制的记录', width / 2, height / 2);
    return [];
  }
  const left = width < 390 ? 61 : 76, right = width - 15, top = 44, bottom = height - (inExport ? 64 : 47);
  const plotWidth = right - left, plotHeight = bottom - top;
  const bars = type === 'bar';
  const categoryWidth = plotWidth / analysis.plot.length;
  const xScale = bars ? null : scale(analysis.plot.map(point => point.x));
  const yScale = scale(analysis.plot.map(point => point.y), bars);
  const atX = value => left + xScale.place(value) * plotWidth;
  const atY = value => bottom - yScale.place(value) * plotHeight;
  ctx.lineWidth = 1;
  ctx.strokeStyle = '#edebf5';
  ctx.font = `10px ${font}`;
  ctx.fillStyle = '#65647a';
  ctx.textBaseline = 'middle';
  ctx.textAlign = 'right';
  for (const tick of yScale.ticks) {
    const position = bottom - tick.fraction * plotHeight;
    ctx.beginPath(); ctx.moveTo(left, position); ctx.lineTo(right, position); ctx.stroke();
    ctx.fillText(textFit(ctx, tick.label, left - 23), left - 7, position);
  }
  ctx.textAlign = 'center';
  const stride = Math.max(1, Math.ceil(57 / categoryWidth));
  const horizontalTicks = bars
    ? analysis.plot.flatMap((point, index) => index % stride ? [] : [{ fraction: (index + 0.5) / analysis.plot.length, label: point.x }])
    : xScale.ticks;
  for (const tick of horizontalTicks) {
    const position = left + tick.fraction * plotWidth;
    if (!bars) {
      ctx.beginPath(); ctx.moveTo(position, top); ctx.lineTo(position, bottom); ctx.stroke();
    }
    ctx.fillText(textFit(ctx, tick.label, bars ? Math.max(35, categoryWidth * stride - 5) : 49), position, bottom + 12);
  }
  ctx.strokeStyle = '#bfbcd2';
  ctx.beginPath(); ctx.moveTo(left, top); ctx.lineTo(left, bottom); ctx.lineTo(right, bottom); ctx.stroke();
  ctx.fillStyle = '#4a465f';
  ctx.font = `11px ${font}`;
  ctx.fillText(textFit(ctx, horizontal, plotWidth), (left + right) / 2, bottom + 33);
  ctx.save();
  ctx.translate(13, (top + bottom) / 2);
  ctx.rotate(-Math.PI / 2);
  ctx.fillText(textFit(ctx, vertical, plotHeight - 4), 0, 0);
  ctx.restore();
  const locations = analysis.plot.map((point, index) => ({
    ...point, px: bars ? left + categoryWidth * (index + 0.5) : atX(point.x), py: atY(point.y)
  }));
  ctx.save();
  ctx.beginPath();
  ctx.rect(left, top, plotWidth, plotHeight);
  ctx.clip();
  if (analysis.regression) {
    const min = Math.min(...analysis.points.map(point => point.x));
    const max = Math.max(...analysis.points.map(point => point.x));
    ctx.beginPath();
    ctx.setLineDash([6, 4]);
    ctx.strokeStyle = '#119473';
    ctx.lineWidth = 2;
    ctx.moveTo(atX(min), atY(analysis.regression.predict(min)));
    ctx.lineTo(atX(max), atY(analysis.regression.predict(max)));
    ctx.stroke();
    ctx.setLineDash([]);
  }
  if (type === 'line') {
    ctx.strokeStyle = color;
    ctx.lineWidth = 1.7;
    ctx.beginPath();
    for (const [index, point] of locations.entries()) {
      if (index === 0) ctx.moveTo(point.px, point.py);
      else ctx.lineTo(point.px, point.py);
    }
    ctx.stroke();
  }
  const chosen = new Set(selected);
  const baseline = bars ? atY(0) : null;
  for (const point of locations) {
    const active = point.ids.some(id => chosen.has(id));
    ctx.fillStyle = color;
    ctx.globalAlpha = active ? 1 : 0.76;
    if (bars) {
      const barWidth = Math.min(44, categoryWidth * 0.65);
      point.rect = { x: point.px - barWidth / 2, y: Math.min(point.py, baseline), width: barWidth, height: Math.max(2, Math.abs(point.py - baseline)) };
      ctx.fillRect(point.rect.x, point.rect.y, point.rect.width, point.rect.height);
    } else {
      ctx.beginPath();
      ctx.arc(point.px, point.py, active ? 6 : 4, 0, Math.PI * 2);
      ctx.fill();
      ctx.strokeStyle = 'white';
      ctx.lineWidth = 1;
      ctx.stroke();
    }
  }
  ctx.restore();
  if (inExport) {
    ctx.font = `11px ${font}`;
    ctx.fillStyle = '#65647a';
    const fit = analysis.regression;
    const method = fit ? ` · ${analysis.transform ? 'B' : '拟合斜率'} ${format(fit.slope)}${analysis.transform ? ' K' : ''} · R² ${format(fit.r2)}` : bars ? ' · 柱高为组内均值' : '';
    ctx.fillText(textFit(ctx, `${project.name} · ${project.source} · 纳入 ${analysis.points.length} 条 / 共 ${project.rows.length} 条${method}`, width - 24), width / 2, height - 12);
  }
  return locations;
}
