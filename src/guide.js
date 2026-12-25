import { AudioEngine } from './audio.js?v=2b960d24';
import { bootScreen } from './boot.js?v=2b960d24';
import { drawVolume } from './deck.js?v=2b960d24';
import { detectInputMode } from './mobile_controls.js?v=2b960d24';
import { bindVolumeInput } from './volume_input.js?v=2b960d24';

const $ = id => document.getElementById(id);

// One device and one gain from the first gesture through the whole game.
export function createSoundCheck(pack) {
  const audio = new AudioEngine(pack);
  audio.setMasterGain(0);
  let started = false;
  return {
    audio,
    unlock() {
      audio.unlock();
      if (!started && audio.masterGain) audio.startPreview();
    },
    change(percent) {
      const level = Number.isFinite(percent) ? Math.min(100, Math.max(0, percent)) : 0;
      // A native range input can be the first interaction. Once a device
      // exists, retry on activation only, never on every drag sample.
      if (level && !audio.ctx) audio.unlock();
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

function initMode(draw) {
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
    $('drop').dataset.mode = mode;
    for (const button of options) button.setAttribute('aria-pressed', String(button.dataset.modeOption === mode));
    draw();
  }
  choose(detected);
  for (const button of options) {
    button.addEventListener('click', event => {
      choose(button.dataset.modeOption);
      if (event.detail) button.blur();
    });
  }
}

export function initGuide(check, canvas) {
  const { audio } = check;
  const screen = bootScreen(audio);
  const guide = $('vol'), game = $('gameVol');
  const indicator = $('soundStatus'), button = $('volBtn'), panel = $('volumePanel'), mute = $('mute');
  const idle = indicator.textContent;
  function updateIndicator() {
    if ($('overlay').hidden) return;
    const message = !audio.masterGain || audio.muted ? idle : audio.preview && audio.ready ?
      (audio.preview.kind === 'title' ? 'Low Beam v2 반복 재생 중' : '테스트음 반복 재생 중') :
      audio.resuming ? '오디오를 시작하는 중입니다.' : '소리가 들리지 않으면 음량을 다시 조절하세요.';
    if (indicator.textContent !== message) indicator.textContent = message;
    screen.draw();
  }
  function showVolume(level) {
    for (const slider of [guide, game]) {
      slider.valueAsNumber = level;
      slider.setAttribute('aria-valuetext', level + '%');
    }
    $('percent').value = level + '%';
    $('volReadout').textContent = audio.muted ? 'OFF' : level + '%';
    mute.setAttribute('aria-pressed', String(audio.muted));
    mute.textContent = audio.muted ? 'UNMUTE' : 'MUTE';
    updateIndicator();
    drawVolume();
  }
  function open(value) {
    panel.hidden = !value;
    button.setAttribute('aria-expanded', String(value));
    if (!value) canvas.focus({ preventScroll: true });
    drawVolume();
  }
  function unlock() {
    check.unlock();
    updateIndicator();
  }

  audio.onStateChange = updateIndicator;
  initMode(screen.draw);
  showVolume(0);
  for (const slider of [guide, game]) {
    bindVolumeInput(slider, $(slider.id + 'Down'), $(slider.id + 'Up'), unlock);
    slider.addEventListener('input', () => showVolume(check.change(slider.valueAsNumber)));
  }
  game.addEventListener('focus', drawVolume);
  game.addEventListener('blur', drawVolume);
  button.addEventListener('click', () => open(panel.hidden));
  mute.addEventListener('click', () => {
    audio.unlock();
    audio.setMuted(!audio.muted);
    showVolume(game.valueAsNumber);
  });
  function outside(event) {
    if (!panel.hidden && !event.target.closest('.tools')) open(false);
  }
  document.addEventListener('pointerdown', outside, true);
  document.addEventListener('focusin', outside);
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) audio.stopPreview();
    else if (!$('overlay').hidden && audio.masterGain) audio.startPreview();
    updateIndicator();
  });
  return { ...screen, updateIndicator, closeVolume: () => open(false) };
}
