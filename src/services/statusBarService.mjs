export const STATUS_BAR_PREFERENCE = 'pika-note:status-bar-collapsed';

export function readStatusBarPreference(storage) {
  try {
    return storage().getItem(STATUS_BAR_PREFERENCE) === 'true';
  } catch {
    return false;
  }
}

export function writeStatusBarPreference(storage, collapsed) {
  try {
    storage().setItem(STATUS_BAR_PREFERENCE, String(collapsed));
  } catch {
    // The control still works when browser storage is unavailable.
  }
}

export function createStatusBarGesture(expand) {
  let start = null;
  let lastTap = null;
  const reset = () => { start = null; lastTap = null; };
  return {
    reset,
    down(event) {
      if (event.isPrimary === false) {
        reset();
        return;
      }
      if (event.pointerType === 'mouse') return;
      start = { id: event.pointerId, x: event.clientX, y: event.clientY, time: event.timeStamp, moved: false };
    },
    move(event) {
      if (!start || event.pointerId !== start.id) return;
      if (Math.hypot(event.clientX - start.x, event.clientY - start.y) > 10) start.moved = true;
    },
    up(event) {
      if (!start || event.pointerId !== start.id) return;
      const { x, y, time, moved } = start;
      start = null;
      const dx = event.clientX - x;
      const dy = event.clientY - y;
      const elapsed = event.timeStamp - time;
      if (elapsed < 0 || elapsed > 700) {
        lastTap = null;
        return;
      }
      if (dy < -32 && -dy > Math.abs(dx) * 1.5) {
        lastTap = null;
        expand();
      } else if (!moved && Math.hypot(dx, dy) <= 10 && elapsed <= 250) {
        if (lastTap && event.timeStamp - lastTap.time <= 350 &&
            Math.hypot(event.clientX - lastTap.x, event.clientY - lastTap.y) <= 24) {
          lastTap = null;
          expand();
        } else {
          lastTap = { x: event.clientX, y: event.clientY, time: event.timeStamp };
        }
      } else {
        lastTap = null;
      }
    }
  };
}
