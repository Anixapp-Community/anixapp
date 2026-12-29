/** Labels live outside the inspected nodes: no positioning changes, even for inputs and SVG. */
export function showInspector() {
  const root = document.documentElement;
  root.dataset.ukv3Debug = '1';
  const layer = document.createElement('div');
  layer.className = 'ukv3-inspector';
  layer.setAttribute('aria-hidden', 'true');
  const title = document.createElement('strong');
  title.textContent = 'UKV3 Inspector';
  layer.append(title);
  const labels = new Map<Element, HTMLSpanElement>();
  let frame = 0;
  function draw() {
    frame = 0;
    // A native modal is in the top layer; no z-index on body can paint over it.
    const dialogs = document.querySelectorAll<HTMLDialogElement>('dialog[open]');
    const host = document.activeElement?.closest('dialog[open]') ?? dialogs[dialogs.length - 1] ?? document.fullscreenElement ?? document.body;
    if (layer.parentElement !== host) host.append(layer);
    const zoom = parseFloat(root.style.zoom) || 1;
    const positions = Array.from(labels, ([node, label]) => {
      if (!host.contains(node)) return { label, rect: null };
      const rect = node.getBoundingClientRect();
      if (rect.width < 2 || rect.height < 2) return { label, rect: null };
      const cs = getComputedStyle(node);
      if (cs.visibility === 'hidden' || cs.display === 'none' || parseFloat(cs.opacity) < 0.05) {
        return { label, rect: null };
      }
      const cx = rect.left + rect.width / 2;
      const cy = rect.top + rect.height / 2;
      if (cx >= 0 && cy >= 0 && cx <= window.innerWidth && cy <= window.innerHeight) {
        const topEl = document.elementFromPoint(cx, cy);
        if (topEl && !node.contains(topEl) && !topEl.contains(node)) {
          return { label, rect: null };
        }
      }
      return { label, rect };
    });
    for (const { label, rect } of positions) {
      label.hidden = !rect;
      if (!rect) continue;
      label.style.transform = `translate(${Math.round(rect.left / zoom)}px, ${Math.max(0, Math.round(rect.top / zoom) - 7)}px)`;
    }
  }
  function schedule() {
    if (!frame) frame = requestAnimationFrame(draw);
  }
  function remove(node: Element) {
    labels.get(node)?.remove();
    labels.delete(node);
  }
  const visible = new IntersectionObserver(entries => {
    for (const { target, isIntersecting } of entries) {
      if (!isIntersecting || !target.isConnected) remove(target);
      else if (!labels.has(target)) {
        const label = document.createElement('span');
        label.textContent = 'UKV3';
        labels.set(target, label);
        layer.append(label);
      }
    }
    schedule();
  });
  function visit(node: Node, added: boolean) {
    if (!(node instanceof Element) || node === layer) return;
    const watch = (el: Element) => {
      if (added) visible.observe(el);
      else { visible.unobserve(el); remove(el); }
    };
    if (node.matches('[data-ukv3]')) watch(node);
    node.querySelectorAll('[data-ukv3]').forEach(watch);
  }
  visit(document.body, true);
  const changes = new MutationObserver(records => {
    for (const record of records) {
      if (layer.contains(record.target)) continue;
      record.removedNodes.forEach(node => visit(node, false));
      record.addedNodes.forEach(node => visit(node, true));
      schedule();
    }
  });
  changes.observe(document.body, { childList: true, subtree: true, attributes: true, attributeFilter: ['class', 'open', 'hidden'] });
  window.addEventListener('scroll', schedule, true);
  window.addEventListener('resize', schedule);
  document.addEventListener('fullscreenchange', schedule);
  document.addEventListener('transitionend', schedule);
  document.addEventListener('animationend', schedule);
  schedule();
  return () => {
    delete root.dataset.ukv3Debug;
    changes.disconnect();
    visible.disconnect();
    window.removeEventListener('scroll', schedule, true);
    window.removeEventListener('resize', schedule);
    document.removeEventListener('fullscreenchange', schedule);
    document.removeEventListener('transitionend', schedule);
    document.removeEventListener('animationend', schedule);
    cancelAnimationFrame(frame);
    layer.remove();
  };
}
