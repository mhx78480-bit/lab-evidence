import test from 'node:test';
import assert from 'node:assert/strict';
import { analyze, csvString, demoProject, fitLine, makeProject, parseCsv, restoreProject } from '../dist/model.mjs';

test('CSV preserves quoted commas, newlines, Chinese text and trailing blanks', () => {
  const matrix = [['组别', '备注', '值'], ['甲,一', '跨行\n“备注”与"引号"', ''], ['乙', '普通', '-3.25']];
  assert.deepEqual(parseCsv(csvString(matrix)), matrix);
  assert.throws(() => parseCsv('x,y\n1'), /列数/);
  assert.throws(() => parseCsv('x,y\n"unterminated,3'), /未闭合/);
});

test('the two demo issues point to the right rows and exclusion updates every calculation', () => {
  const project = demoProject();
  const before = analyze(project);
  assert.deepEqual(before.issues.map(({ row, col, kind }) => [row, col, kind]), [[19, 0, 'duplicate'], [20, 3, 'number']]);
  assert.equal(before.points.length, 19);
  assert.deepEqual(before.omitted, [20]);
  project.rows[18].excluded = true;
  project.rows[18].reason = '与原始记录重复';
  const after = analyze(project);
  assert.deepEqual(after.omitted, [19, 20]);
  assert.equal(after.groups.find(group => group.label === 'C').ids.length, 3);
  assert.equal(after.points.length, 18);
  assert.ok(Math.abs(after.regression.slope - 0.2) < 0.002);
  assert.equal(project.original.rows[18].cells[3], '3.04');
});

test('fit, residual, group mean and sample deviation match a hand-computable example', () => {
  const project = makeProject('known', [['x', 'y', '组'], ['1', '2', 'A'], ['2', '4', 'A'], ['3', '6', 'A']], 'fixture');
  project.chart.fit = true;
  project.chart.group = 2;
  const result = analyze(project);
  assert.equal(result.regression.slope, 2);
  assert.equal(result.regression.intercept, 0);
  assert.equal(result.regression.r2, 1);
  assert.deepEqual(result.groups, [{ label: 'A', mean: 4, sd: 2, ids: [1, 2, 3] }]);
  assert.ok(result.points.every(point => point.y - result.regression.predict(point.x) === 0));
  assert.equal(fitLine([{ x: 1, y: 2 }, { x: 1, y: 4 }]), null);
  assert.equal(fitLine([{ x: 1, y: 2 }, { x: 2, y: 2 }]).r2, null);
  project.chart.type = 'bar';
  project.chart.x = 2;
  assert.deepEqual(analyze(project).plot, [{ x: 'A', y: 4, ids: [1, 2, 3] }]);
});

test('a backup restores a new copy and validates data before rendering', () => {
  const project = demoProject();
  const copy = restoreProject(JSON.parse(JSON.stringify({ schemaVersion: 1, project })));
  assert.notEqual(copy.id, project.id);
  assert.deepEqual(analyze(copy).issues, analyze(project).issues);
  delete project.rows[0].cells[0];
  assert.throws(() => restoreProject(JSON.parse(JSON.stringify({ schemaVersion: 1, project }))), /无法恢复/);
});
