// Explicit device hints also cover tablets used with a mouse or trackpad.
export function detectInputMode({ coarse, maxTouchPoints = 0, mobile, userAgent = '', width, height, hover }) {
  if (mobile || /\b(Android|iPhone|iPod|iPad|Mobile|Tablet|Silk)\b/i.test(userAgent)) return 'mobile';
  if (maxTouchPoints > 1 && /\b(Macintosh|MacIntel)\b/i.test(userAgent)) return 'mobile';
  if (hover) return 'pc'; // A touch laptop can report many touch points.
  if (coarse) return 'mobile';

  // Use size only as a fallback for touch devices without a hovering pointer.
  const shortSide = Math.min(width, height);
  return maxTouchPoints > 0 && hover === false && shortSide > 0 && shortSide <= 1024 ? 'mobile' : 'pc';
}

function padDirection(x, y) {
  if (Math.hypot(x, y) < 0.1) return null;
  if (Math.abs(x) > Math.abs(y)) return x < 0 ? 'A' : 'D';
  return y < 0 ? 'W' : 'S';
}

export function bindTouchControls(root, input) {
  const pad = root.querySelector('[data-pad]');
  const directions = new Map(Array.from(pad.querySelectorAll('[data-dir]'), el => [el.dataset.dir, el]));
  const pointers = new Map();

  // Each contact is its own Controls source. The pad's D and the D button
  // share a logical key but have independent pressed indicators.
  function select(contact, next) {
    const prev = contact.pressed;
    if (prev === next) return;
    contact.pressed = next;
    if (prev) {
      input.up(contact);
      if (![...pointers.values()].some(p => p.pressed === prev)) prev.classList.remove('pressed');
    }
    if (next) {
      input.down(next.dataset.dir ?? next.dataset.key, contact);
      next.classList.add('pressed');
    }
  }

  function track(contact, event) {
    const { control } = contact;
    const { left, top, width, height } = control.getBoundingClientRect();
    function hit(point) {
      const x = (point.clientX - left) / width;
      const y = (point.clientY - top) / height;
      if (!(x >= 0 && x <= 1 && y >= 0 && y <= 1)) return null;
      if (control !== pad) {
        const round = control.dataset.key === 'SPACE' || control.dataset.key === 'D';
        return round && Math.hypot(x - .5, y - .5) > .5 ? null : control;
      }
      return directions.get(padDirection(x - 0.5, y - 0.5)) ?? null;
    }
    // A fast sweep can cross several sectors in one browser dispatch.
    for (const point of event.getCoalescedEvents?.() ?? []) select(contact, hit(point));
    select(contact, hit(event));
  }

  function end(id) {
    const contact = pointers.get(id);
    if (!contact) return;
    pointers.delete(id);
    select(contact, null);
    if (contact.control.hasPointerCapture(id)) contact.control.releasePointerCapture(id);
  }

  function down(event) {
    if (event.button !== 0) return;
    event.preventDefault();
    const { pointerId, currentTarget: control } = event;
    end(pointerId);
    // Capture even a neutral start so a thumb can slide out of the dead zone.
    try { control.setPointerCapture(pointerId); }
    catch { return; } // The pointer already ended.
    const contact = { control, pressed: null };
    pointers.set(pointerId, contact);
    track(contact, event);
  }

  function move(event) {
    const contact = pointers.get(event.pointerId);
    if (contact?.control !== event.currentTarget) return;
    event.preventDefault();
    track(contact, event);
  }

  function finish(event) {
    if (event.type === 'lostpointercapture' && event.target !== event.currentTarget) return;
    if (pointers.get(event.pointerId)?.control === event.currentTarget) end(event.pointerId);
  }

  for (const control of [pad, ...root.querySelectorAll('[data-key]')]) {
    control.addEventListener('pointerdown', down);
    control.addEventListener('pointermove', move);
    control.addEventListener('pointerup', finish);
    control.addEventListener('pointercancel', finish);
    control.addEventListener('lostpointercapture', finish);
  }

  return {
    clear() {
      for (const id of pointers.keys()) end(id);
    },
  };
}
