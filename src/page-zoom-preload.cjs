const { ipcRenderer } = require('electron');

let wheelTicks = 0;
let lastWheel = 0;

window.addEventListener('wheel', (event) => {
  if (!event.isTrusted || !event.ctrlKey || event.altKey || event.metaKey || !event.deltaY) return;
  event.preventDefault();
  event.stopImmediatePropagation();

  // Chromium divides native wheel ticks by the device pixel ratio and truncates the result.
  const density = window.devicePixelRatio;
  const ticks = density * (event.wheelDeltaY || -event.deltaY * ([1, 40, 120][event.deltaMode] || 1));
  const notch = Math.round(ticks / 120) * 120;
  const movement = notch && Math.abs(ticks - notch) <= density ? notch : ticks;
  if (event.timeStamp - lastWheel > 250 || Math.sign(movement) !== Math.sign(wheelTicks)) wheelTicks = 0;
  lastWheel = event.timeStamp;
  wheelTicks += movement;
  const steps = Math.trunc(wheelTicks / 120);
  if (!steps) return;
  wheelTicks %= 120;
  ipcRenderer.send('paper:wheel-zoom', Math.max(-25, Math.min(25, steps)));
}, { capture: true, passive: false });
