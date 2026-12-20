// Match the painted track edge to edge, including the first few percent
// normally occupied by the native range thumb.
export function bindVolumeInput(slider, minus, plus, unlock) {
  let pointerId = null, initial;

  function emit(type) {
    slider.dispatchEvent(new Event(type, { bubbles: true }));
  }

  function setLevel(level) {
    const next = Math.max(0, Math.min(100, Math.round(level)));
    if (next === slider.valueAsNumber) return false;
    slider.valueAsNumber = next;
    emit('input');
    return true;
  }

  function track(event) {
    const { left, width } = slider.getBoundingClientRect();
    if (width > 0) setLevel((event.clientX - left) * 100 / width);
  }

  // Some engines also drag the native thumb from touch events, independently
  // of the compatibility mouse events suppressed by canceling pointerdown.
  for (const type of ['touchstart', 'touchmove']) {
    slider.addEventListener(type, event => event.preventDefault(), { passive: false });
  }
  // A cancelled touchstart can suppress click. Keep both activation paths
  // independent of the drag and of whether the value actually changed.
  for (const type of ['touchend', 'click']) {
    slider.addEventListener(type, () => { if (!slider.disabled) unlock(); });
  }
  slider.addEventListener('pointerdown', event => {
    if (event.button !== 0 || slider.disabled) return;
    event.preventDefault();
    if (pointerId !== null) return;
    unlock();
    try { slider.setPointerCapture(event.pointerId); }
    catch { return; } // The pointer is no longer active.
    pointerId = event.pointerId;
    initial = slider.valueAsNumber;
    slider.focus({ preventScroll: true });
    track(event);
  });
  slider.addEventListener('pointermove', event => {
    if (event.pointerId !== pointerId) return;
    event.preventDefault();
    track(event);
  });

  function finish(event) {
    if (event.type === 'pointerup' && !slider.disabled && event.button === 0 &&
        (pointerId === null || event.pointerId === pointerId)) unlock();
    if (event.pointerId !== pointerId) return;
    if (event.type === 'pointerup') {
      event.preventDefault();
      track(event);
    }
    pointerId = null;
    if (slider.hasPointerCapture(event.pointerId)) slider.releasePointerCapture(event.pointerId);
    if (slider.valueAsNumber !== initial) emit('change');
  }
  for (const type of ['pointerup', 'pointercancel', 'lostpointercapture']) {
    slider.addEventListener(type, finish);
  }

  // Keep native range focus, keyboard stepping, and input/change events.
  slider.addEventListener('keydown', event => {
    if (/^(Arrow(Left|Right|Up|Down)|Home|End|PageUp|PageDown)$/.test(event.key)) unlock();
  });
  for (const [button, step] of [[minus, -5], [plus, 5]]) {
    button.addEventListener('click', () => {
      if (slider.disabled) return;
      unlock();
      if (setLevel(slider.valueAsNumber + step)) emit('change');
    });
  }
}
