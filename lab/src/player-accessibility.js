// Keyboard and accessibility behavior for the player shell. No simulation work.
export function installPlayerAccessibility(doc = document) {
  const view = doc.defaultView;
  if (!view || doc.body.dataset.playerAccessibility === 'ready') return;
  doc.body.dataset.playerAccessibility = 'ready';
  doc.body.classList.toggle('is-embedded', view.parent !== view);
  const fullscreen = () => doc.body.classList.toggle('is-fullscreen', Boolean(doc.fullscreenElement));
  doc.addEventListener('fullscreenchange', fullscreen);
  fullscreen();

  // Keep reading and keyboard order aligned with the narrow-screen layout.
  // Moving the real nodes also preserves the engines' existing element handles.
  const column = doc.querySelector('.main-column');
  const sceneNav = doc.querySelector('.player-scene-nav');
  const viewport = doc.querySelector('.viewport-card');
  const metrics = doc.querySelector('.live-metrics-v3');
  const instruments = doc.querySelector('.instrument-strip');
  const narrow = view.matchMedia('(max-width:750px)');
  const arrange = () => {
    if (!column || !viewport || !metrics || !instruments) return;
    const focused = doc.activeElement;
    const ordered = narrow.matches ? [viewport, metrics, instruments] : [metrics, viewport, instruments];
    let before = sceneNav ? sceneNav.nextSibling : column.firstChild;
    for (const element of ordered) {
      if (element !== before) column.insertBefore(element, before);
      before = element.nextSibling;
    }
    if (focused && focused !== doc.body && focused.isConnected && doc.activeElement !== focused) focused.focus({preventScroll:true});
  };
  arrange();
  if (narrow.addEventListener) narrow.addEventListener('change', arrange);
  else narrow.addListener(arrange);

  // Advanced controls do not need to compete with the running canvas. Existing
  // shortcuts still reveal and focus their panel inside the native disclosure.
  const settings = doc.querySelector('#demo-settings');
  if (settings) {
    for (const tab of doc.querySelectorAll('[data-panel]')) {
      tab.addEventListener('click', () => { settings.open = true; });
    }
    for (const [id, panel] of [['jump-population', 'population'], ['show-performance', 'performance']]) {
      const trigger = doc.querySelector('#' + id);
      trigger?.addEventListener('click', () => {
        settings.open = true;
        const selected = doc.querySelector('[data-panel="' + panel + '"]');
        selected?.focus({preventScroll:true});
        settings.scrollIntoView({block:'nearest'});
      });
    }
  }

  const isVisible = el => !el.disabled && !el.closest('[hidden]');
  const revealHorizontally = (item, container) => {
    const r = item.getBoundingClientRect(), c = container.getBoundingClientRect();
    if (r.left < c.left) container.scrollLeft -= c.left - r.left + 6;
    else if (r.right > c.right) container.scrollLeft += r.right - c.right + 6;
  };

  // Tabs use manual activation: arrows move focus; Enter / Space chooses a tab.
  // Selecting a tab remains separate from moving keyboard focus.
  for (const list of doc.querySelectorAll('[role="tablist"], [role="toolbar"]')) {
    const tabs = list.getAttribute('role') === 'tablist';
    const buttons = [...list.querySelectorAll(tabs ? '[role="tab"]' : 'button')];
    const sync = () => {
      const available = buttons.filter(isVisible);
      const selected = available.find(b => tabs ? b.getAttribute('aria-selected') === 'true' : b.classList.contains('active')) || available[0];
      for (const button of buttons) button.tabIndex = button === selected ? 0 : -1;
    };
    sync();
    const observer = new view.MutationObserver(sync);
    for (const button of buttons) observer.observe(button, {attributes:true, attributeFilter:['aria-selected','class','hidden','disabled']});
    list.addEventListener('keydown', e => {
      if (e.altKey || e.ctrlKey || e.metaKey) return;
      const button = e.target.closest('button');
      if (!buttons.includes(button)) return;
      const available = buttons.filter(isVisible), index = available.indexOf(button);
      let next;
      if (e.key === 'ArrowRight') next = available[(index + 1) % available.length];
      else if (e.key === 'ArrowLeft') next = available[(index - 1 + available.length) % available.length];
      else if (e.key === 'Home') next = available[0];
      else if (e.key === 'End') next = available.at(-1);
      if (!next) return;
      e.preventDefault();
      for (const b of buttons) b.tabIndex = b === next ? 0 : -1;
      next.focus({preventScroll:true});
      revealHorizontally(next, list);
    });
    list.addEventListener('focusin', e => {
      const button = e.target.closest('button');
      if (buttons.includes(button)) revealHorizontally(button, list);
    });
  }

  // Existing controls publish their selected state through the active class.
  // Mirror that state for assistive technology without coupling to the engines.
  const toggles = [...doc.querySelectorAll('[data-demo], [data-tool], [data-edit], [data-field], [data-mode], [data-scene], [data-plate], [data-encounter]')];
  const syncPressed = target => target.setAttribute('aria-pressed', String(target.classList.contains('active')));
  const pressedObserver = new view.MutationObserver(records => {
    for (const target of new Set(records.map(record => record.target))) syncPressed(target);
  });
  for (const toggle of toggles) {
    syncPressed(toggle);
    pressedObserver.observe(toggle, {attributes:true, attributeFilter:['class']});
  }
}
