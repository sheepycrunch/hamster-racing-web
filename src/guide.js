import { AudioEngine } from './audio.js';
import { buildLogoMask, LOGO_INK } from './font.js';
import { detectInputMode } from './mobile_controls.js';

// The native mixer and standalone tools default to unity. Every browser session
// starts silent, even on a reload where the browser restores form values.
export function createSoundCheck(pack) {
  const audio = new AudioEngine(pack);
  audio.setMasterGain(0);
  let started = false;
  return {
    audio,
    change(percent) {
      const level = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
      if (level) audio.unlock();
      audio.setMasterGain((level / 100) ** 2);
      if (audio.muted) audio.setMuted(false);
      if (!started && level) audio.startPreview();
      else audio.stopPreview();
      return level;
    },
    start() {
      started = true;
      audio.stopPreview();
      audio.unlock();
    },
  };
}

export function initGuide() {
  const logo = document.getElementById('logo');
  const ctx = logo.getContext('2d');
  const mask = buildLogoMask();
  const image = ctx.createImageData(logo.width, logo.height);
  for (let i = 0; i < mask.length; i++) {
    if (!mask[i]) continue;
    image.data.set(LOGO_INK[mask[i]], 4 * i);
    image.data[4 * i + 3] = 255;
  }
  ctx.putImageData(image, 0, 0);

  const detected = detectInputMode({
    coarse: matchMedia('(pointer: coarse)').matches,
    hover: matchMedia('(hover: hover)').matches,
    maxTouchPoints: navigator.maxTouchPoints,
    mobile: navigator.userAgentData?.mobile,
    userAgent: navigator.userAgent,
    width: innerWidth, height: innerHeight,
  });
  const options = document.querySelectorAll('[data-mode-option]');
  function choose(mode) {
    document.getElementById('drop').dataset.mode = mode;
    document.getElementById('modeInfo').textContent = mode === detected ? '자동 감지' : '직접 선택';
    for (const button of options) button.setAttribute('aria-pressed', String(button.dataset.modeOption === mode));
  }
  choose(detected);
  for (const button of options) {
    button.addEventListener('click', event => {
      choose(button.dataset.modeOption);
      if (event.detail) button.blur();
    });
  }
}

export function bindVolume(check, canvas) {
  const { audio } = check;
  const $ = id => document.getElementById(id);
  const guide = $('vol'), game = $('gameVol');
  const indicator = $('soundStatus'), button = $('volBtn'), panel = $('volumePanel'), mute = $('mute');
  const idle = indicator.textContent;
  function updateIndicator() {
    const playing = !!audio.preview && audio.ready;
    indicator.classList.toggle('playing', playing);
    const message = !audio.masterGain ? idle : playing ? '테스트음 반복 재생 중' : '테스트음을 재생할 수 없습니다.';
    if (indicator.textContent !== message) indicator.textContent = message;
  }
  function showVolume(percent) {
    for (const slider of [guide, game]) {
      slider.value = percent;
      slider.style.setProperty('--position', percent + '%');
      slider.setAttribute('aria-valuetext', percent + '%');
    }
    $('percent').value = percent + '%';
    $('volReadout').textContent = audio.muted ? 'OFF' : percent + '%';
    button.classList.toggle('silent', audio.muted || !audio.masterGain);
    mute.setAttribute('aria-pressed', String(audio.muted));
    mute.textContent = audio.muted ? 'UNMUTE' : 'MUTE';
    if (audio.ctx) audio.ctx.addEventListener('statechange', updateIndicator);
    updateIndicator();
  }
  function open(value) {
    panel.hidden = !value;
    button.setAttribute('aria-expanded', String(value));
    if (!value) canvas.focus({ preventScroll: true });
  }
  showVolume(0);
  guide.disabled = false;
  const thumb = parseFloat(getComputedStyle(guide).getPropertyValue('--thumb-width'));
  for (const slider of [guide, game]) {
    slider.addEventListener('pointerdown', () => audio.unlock());
    // Native touch dragging can ignore the first ~16 px, including the whole
    // 0-5% region on a phone. Pointer moves arrive even for those short drags.
    slider.addEventListener('pointermove', event => {
      if (event.pointerType !== 'touch' || !event.isPrimary || !event.buttons) return;
      const { left, width } = slider.getBoundingClientRect();
      if (width <= thumb) return;
      const next = Math.round(100 * (event.clientX - left - thumb / 2) / (width - thumb));
      const previous = slider.value;
      slider.valueAsNumber = next;
      if (slider.value !== previous) slider.dispatchEvent(new Event('input', { bubbles: true }));
    });
    // Some touch browsers only grant user activation at the end of a drag.
    slider.addEventListener('pointerup', () => {
      if (!audio.ready && slider.valueAsNumber) showVolume(check.change(slider.valueAsNumber));
    });
    slider.addEventListener('input', () => showVolume(check.change(slider.valueAsNumber)));
  }
  button.addEventListener('click', () => open(panel.hidden));
  mute.addEventListener('click', () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    showVolume(game.valueAsNumber);
  });
  document.addEventListener('pointerdown', event => {
    if (!panel.hidden && !event.target.closest('.tools')) open(false);
  }, true);
  document.addEventListener('focusin', event => {
    if (!panel.hidden && !event.target.closest('.tools')) open(false);
  });
  return () => open(false);
}
