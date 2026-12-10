import test from 'node:test';
import assert from 'node:assert/strict';
import { drawingTypes } from '@luxalgo/vela/plugin';
import { drawingGroups, drawingCatalog, defaultDrawingTools, readDrawingTools, groupTool, clampToolbarPosition } from './drawing-catalog.ts';
import { customToolType } from './custom-drawing-tools.ts';
import designIcons from '../design/tool-icons.json' with { type: 'json' };

test('grouped catalog exposes every registered drawing exactly once, with engine icons', () => {
  const tools = drawingGroups.flatMap(group => group.tools);
  assert.deepEqual(new Set(tools.map(tool => tool.type)), new Set(drawingTypes().map(tool => tool.type)));
  assert.equal(tools.length, drawingCatalog.size);
  for (const tool of tools) { assert.ok(tool.label); assert.match(tool.icon, /<svg/); }
  for (const group of drawingGroups) assert.deepEqual(new Set(group.sections.flatMap(section => section.tools.map(tool => tool.type))), new Set(group.tools.map(tool => tool.type)));
});
test('favorites preserve insertion order, drop unknown entries and cannot duplicate', () => {
  const restored = readDrawingTools({ favorites: ['ray', 'hline', 'ray', 'not-a-tool', 1], visible: false });
  assert.deepEqual(restored.favorites, ['ray', 'hline']);
  assert.equal(restored.visible, false);
});
test('a group recalls only a tool belonging to that group', () => {
  const group = drawingGroups[0];
  const restored = readDrawingTools({ lastUsed: { [group.id]: 'ray', text: 'ray', missing: 'text' } });
  assert.equal(groupTool(group, restored).type, 'ray');
  assert.deepEqual(restored.lastUsed, { [group.id]: 'ray' });
  assert.equal(groupTool(group, defaultDrawingTools()).type, group.tools[0].type);
});
test('malformed settings and out-of-bounds positions restore safely', () => {
  for (const value of [null, undefined, 'bad']) assert.deepEqual(readDrawingTools(value), defaultDrawingTools());
  assert.deepEqual(readDrawingTools({ position: { x: -10, y: 99 } }).position, { x: 0, y: 1 });
  assert.deepEqual(readDrawingTools({ position: { x: NaN, y: Infinity } }).position, defaultDrawingTools().position);
});
test('favorites bar remains inside the chart after resize and with many tools', () => {
  for (const [width, height, barWidth] of [[1000, 700, 200], [350, 250, 334], [600, 350, 584]]) {
    for (const x of [0, .5, 1]) for (const y of [0, .5, 1]) {
      const position = clampToolbarPosition(x, y, width, height, barWidth, 34);
      assert.ok(position.left >= 8 && position.left + barWidth <= width - 8);
      assert.ok(position.top >= 8 && position.top + 34 <= height - 8);
    }
  }
});

test('every tool in tool-icons.json resolves to a registered functional drawing type with zero disabled items', () => {
  const plainLabel = label => label.replace(/<[^>]*>/g, '').replace(/&amp;/g, '&').replace(/\?+$/, '').trim();
  const labelKey = label => plainLabel(label).replace(/&/g, ' and ').toLowerCase().replace(/[^a-z0-9]/g, '');
  const nativeAliases = {
    regressiontrend: 'regressionchannel', fibtimezone: 'fibtimezones',
    gannsquarefixed: 'gannsquare', cypherpattern: 'cypher',
    elliottimpulsewave12345: 'elliottimpulse', longposition: 'position',
    shortposition: 'position', pricerange: 'datepricerange', daterange: 'datepricerange',
    flagmark: 'flagmark', iconmarker: 'iconstamp',
  };
  const catalogByLabel = new Map();
  for (const group of drawingGroups) {
    for (const tool of group.tools) {
      const k = labelKey(tool.label);
      catalogByLabel.set(k, [...(catalogByLabel.get(k) ?? []), tool.type]);
    }
  }
  const registered = new Map(drawingTypes().map(meta => [meta.type, meta]));
  const unresolved = [];
  for (const [groupName, entries] of Object.entries(designIcons)) {
    for (const entry of entries) {
      const text = plainLabel(entry.label);
      const key = labelKey(text);
      const ids = catalogByLabel.get(key) ?? [];
      const resolvedId = ids[0] ?? nativeAliases[key] ?? customToolType(text) ?? null;
      if (!resolvedId || !registered.has(resolvedId)) {
        unresolved.push(`${groupName}:${text}`);
      }
    }
  }
  assert.deepEqual(unresolved, []);

  // Verify every custom drawing type instantiates, returns schema, bounds and hitTest cleanly.
  const fakeProj = { xOf: t => t, yOf: p => 500 - p };
  for (const meta of drawingTypes()) {
    if (!meta.type.startsWith('tv_')) continue;
    const instance = meta.create({
      id: `test-${meta.type}`,
      paneId: 'price',
      anchors: [
        { time: 10, price: 100 }, { time: 30, price: 120 }, { time: 50, price: 110 },
        { time: 70, price: 130 }, { time: 90, price: 115 }, { time: 110, price: 140 },
      ],
    });
    const schema = instance.anchorSchema();
    assert.ok(schema.min >= 1 && schema.max >= schema.min, meta.type);
    assert.ok(instance.bounds(fakeProj), meta.type);
    assert.ok(instance.priceRange(), meta.type);
    assert.equal(typeof instance.hitTest(10, 400, fakeProj, 8), 'boolean', meta.type);
    assert.ok(Array.isArray(instance.schema().fields), meta.type);
  }
});
