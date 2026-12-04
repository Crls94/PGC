const { test } = require('node:test');
const assert = require('node:assert/strict');
const fs = require('node:fs');
const path = require('node:path');
const vm = require('node:vm');
const ts = require('typescript');

const source = ts.transpileModule(fs.readFileSync(path.join(__dirname, '../src/CheckList.tsx'), 'utf8'), {
  compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX },
}).outputText;

// Ejecuta el componente real con un useState mínimo, sin DOM.
function setup(props) {
  const states = [];
  let cursor, tree;
  const context = { exports: {}, require(name) {
    if (name === 'react/jsx-runtime') return { jsx: (type, p) => ({ type, props: p }), jsxs: (type, p) => ({ type, props: p }) };
    if (name === 'react') return { useState(initial) {
      const i = cursor++;
      if (!(i in states)) states[i] = initial;
      return [states[i], value => { states[i] = typeof value === 'function' ? value(states[i]) : value; }];
    } };
    throw new Error(name);
  } };
  vm.runInNewContext(source, context);
  const render = () => { cursor = 0; tree = context.exports.CheckList(props); return tree; };
  const nodes = (node = tree) => !node || typeof node !== 'object' ? [] : Array.isArray(node)
    ? node.flatMap(nodes) : [node, ...nodes(node.props?.children ?? null)];
  const boxes = () => nodes().filter(n => n.type === 'input' && n.props.type === 'checkbox');
  const marcadas = () => boxes().filter(b => b.props.checked).map(b => b.props.value);
  const click = value => { boxes().find(b => b.props.value === value).props.onChange(); render(); };
  const clearButton = () => nodes().find(n => n.type === 'button');
  render();
  return { render, boxes, marcadas, click, clearButton };
}

const options = [{ value: 'Docker', label: 'Docker' }, { value: 'API REST', label: 'API REST' }, { value: 'QA', label: 'QA' }];

test('un clic marca y un segundo clic desmarca la misma opción', () => {
  const h = setup({ legend: 'Etiquetas', name: 'etiquetaSeleccionada', options });
  assert.deepEqual(h.marcadas(), []);
  h.click('Docker'); h.click('QA');
  assert.deepEqual([...h.marcadas()], ['Docker', 'QA'], 'Marcar varias no desmarca las demás');
  h.click('Docker');
  assert.deepEqual([...h.marcadas()], ['QA']);
  assert.ok(h.boxes().every(b => b.props.name === 'etiquetaSeleccionada'), 'Se envían con el mismo nombre de campo');
});

test('«Quitar selección» solo aparece con opciones marcadas y las desmarca todas', () => {
  const h = setup({ legend: 'Documentos relacionados', name: 'relacionados', options });
  assert.equal(h.clearButton(), undefined);
  h.click('Docker'); h.click('API REST');
  assert.equal(h.clearButton().props.type, 'button', 'No envía el formulario');
  h.clearButton().props.onClick(); h.render();
  assert.deepEqual(h.marcadas(), []);
  assert.equal(h.clearButton(), undefined);
});
