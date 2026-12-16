const $=id=>document.getElementById(id);
// The anatomy uses the actual educational JavaScript port, not a mock algorithm.
let anatomy, nextValue, lastRemoved = null, followedID = 4, lastAnatomyMessage = '';
function resetAnatomy() {
  anatomy = new MagicContainer(8);
  ['A','B','C','D','E'].forEach(v => anatomy.insert(v));
  nextValue = 5;
  lastRemoved = null;
  followedID = 4;
  $('anatomy-handle').value = '4';
  drawAnatomy('Five live values fill the dense prefix. IDs 5, 6 and 7 are free.', []);
}
function drawAnatomy(message, highlights = []) {
  const ids = anatomy.ids, sparse = anatomy.sparse, values = anatomy.values, n = anatomy.size;
  lastAnatomyMessage = message;
  $('anatomy-count').textContent = `${n} LIVE / 8 SLOTS`;
  const rows = [
    { name: 'sparse', sub: 'ID → position', values: [...sparse], kind: 'sparse' },
    { name: 'ids', sub: 'position → ID', values: [...ids], kind: 'ids' },
    { name: 'values', sub: 'packed payload', values: Array.from({ length: 8 }, (_, i) => values[i] ?? '·'), kind: 'payload' }
  ];
  $('array-visualization').replaceChildren(...rows.map(row => {
    const wrap = document.createElement('div'); wrap.className = 'array-row';
    const label = document.createElement('div'); label.className = 'array-label'; label.innerHTML = `${row.name}<span>${row.sub}</span>`; wrap.append(label);
    const cells = document.createElement('div'); cells.className = 'array-cells';
    row.values.forEach((value, i) => {
      const live = row.kind === 'sparse' ? sparse[i] < n : i < n;
      const cell = document.createElement(row.kind === 'payload' && live ? 'button' : 'div');
      const identity = row.kind === 'sparse' ? i : ids[i];
      cell.className = `array-cell ${!live ? 'free' : row.kind === 'payload' ? 'payload' : ''}${highlights.includes(identity) ? ' highlight' : ''}${identity === followedID ? ' traced' : ''}${i === n-1 && row.kind !== 'sparse' ? ' boundary' : ''}`;
      cell.dataset.identity = identity;
      const idx = document.createElement('span'); idx.className = 'cell-index'; idx.textContent = i;
      cell.append(idx, document.createTextNode(value));
      if (row.kind === 'payload' && live) {
        cell.title = `Erase ${value} (ID ${ids[i]})`;
        cell.setAttribute('aria-label', cell.title);
        cell.addEventListener('click', () => eraseAnatomy(ids[i]));
      } else cell.title = `${row.name}[${i}] = ${value}${live ? ' · live' : ' · free'}`;
      cells.append(cell);
    });
    wrap.append(cells); return wrap;
  }));
  $('anatomy-log').textContent = message;
  const live = anatomy.contains(followedID);
  $('anatomy-resolution').textContent = live
    ? `ID ${followedID} → position ${sparse[followedID]} → ${anatomy.get(followedID)}`
    : `ID ${followedID} is free. It has no live value.`;
  $('anatomy-resolution').classList.toggle('free', !live);
  $('invariant-status').textContent = anatomy.assertInvariants() ? '✓ sparse[ids[d]] = d for all 8 positions' : 'Invariant failed';
  const bIndex = values.indexOf('B');
  $('anatomy-erase').textContent = bIndex >= 0 ? 'Erase B' : n ? `Erase ${values[Math.min(1,n-1)]}` : 'Pool empty';
  $('anatomy-erase').disabled = n === 0;
  $('anatomy-insert').textContent = n === 8 ? 'Pool full' : `Insert ${String.fromCharCode(65 + nextValue % 26)}`;
  $('anatomy-insert').disabled = n === 8;
}
function eraseAnatomy(id) {
  const d = anatomy.sparse[id], last = anatomy.size - 1, value = anatomy.get(id), movedID = anatomy.ids[last], movedValue = anatomy.values[last];
  anatomy.erase(id); lastRemoved = id;
  drawAnatomy(d === last ? `Removed ${value} (ID ${id}) from the tail. No payload needs to move; ID ${id} becomes the first free ID.` : `Removed ${value} (ID ${id}). ${movedValue} moved from dense position ${last} to ${d}, keeping ID ${movedID}. ID ${id} is now first in the free suffix.`, [id,movedID]);
}
$('anatomy-erase').addEventListener('click', () => {
  if (!anatomy.size) return;
  const values = anatomy.values; const b = values.indexOf('B'); eraseAnatomy(anatomy.ids[b >= 0 ? b : Math.min(1, anatomy.size-1)]);
});
$('anatomy-insert').addEventListener('click', () => {
  const value = String.fromCharCode(65 + nextValue++ % 26); const id = anatomy.insert(value);
  drawAnatomy(`Inserted ${value} at dense position ${anatomy.size-1}, using free ID ${id}.${id === lastRemoved ? ' An old integer reference to the removed object would now name this new value.' : ''}`, [id]);
});
$('anatomy-reset').addEventListener('click', resetAnatomy);
$('anatomy-handle').addEventListener('change', () => {
  followedID = Number($('anatomy-handle').value);
  drawAnatomy(lastAnatomyMessage);
});
resetAnatomy();

