const { ipcRenderer } = require('electron');

const ticksPerNotch = 120;
const gestureGap = 250;
let remainingTicks = 0;
let lastDirection = 0;
let lastWheel = 0;

window.addEventListener('wheel', (event) => {
  if (!event.isTrusted || !event.ctrlKey || event.altKey || event.metaKey || !(event.wheelDeltaY || event.deltaY)) return;
  event.preventDefault();
  event.stopImmediatePropagation();

  // Chromium divides native wheel ticks by the device pixel ratio and truncates the result.
  const density = window.devicePixelRatio;
  const ticks = density * (event.wheelDeltaY || -event.deltaY * ([1, 40, ticksPerNotch][event.deltaMode] || 1));
  const notch = Math.round(ticks / ticksPerNotch) * ticksPerNotch;
  const movement = notch && Math.abs(ticks - notch) <= density ? notch : ticks;
  const direction = Math.sign(movement);
  if (event.timeStamp - lastWheel > gestureGap || direction !== lastDirection) remainingTicks = 0;
  lastWheel = event.timeStamp;
  lastDirection = direction;
  // Start the gesture immediately. Count the rest of that notch before another step.
  remainingTicks += Math.abs(movement);
  const steps = Math.ceil(remainingTicks / ticksPerNotch);
  remainingTicks -= steps * ticksPerNotch;
  if (steps) ipcRenderer.send('paper:wheel-zoom', direction * Math.min(25, steps));
}, { capture: true, passive: false });
