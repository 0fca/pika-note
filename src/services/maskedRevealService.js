// Reveal state is presentation-only; it never receives or stores the field value.
export function createMaskedRevealController({
  onChange = () => {},
  now = () => Date.now(),
  canHover = () => false
} = {}) {
  let revealed = false;
  let contact = null;
  let previousTap = null;
  let ignoreHoverUntil = 0;
  const distance = (a, b) => Math.hypot(a.x - b.x, a.y - b.y);
  const point = event => ({ x: event.clientX || 0, y: event.clientY || 0 });
  const eventTime = event => Number.isFinite(event.timeStamp) ? event.timeStamp : now();
  const setRevealed = value => {
    if (revealed !== value) {
      revealed = value;
      onChange(value);
    }
  };
  const cancelGesture = () => {
    contact = null;
    previousTap = null;
  };
  const isHoverPointer = event =>
    (event.pointerType === 'mouse' || event.pointerType === 'pen') &&
    !event.sourceCapabilities?.firesTouchEvents &&
    !event.buttons && now() >= ignoreHoverUntil && canHover();

  return {
    get revealed() { return revealed; },
    toggle() {
      cancelGesture();
      setRevealed(!revealed);
    },
    hide() {
      cancelGesture();
      setRevealed(false);
    },
    pointerEnter(event) {
      if (isHoverPointer(event)) setRevealed(true);
    },
    pointerLeave(event) {
      if (event.pointerType === 'mouse' || event.pointerType === 'pen') {
        setRevealed(false);
        cancelGesture();
      } else if (contact) {
        cancelGesture();
      }
    },
    pointerDown(event, allowTap = true) {
      if (event.pointerType !== 'touch') {
        previousTap = null;
        return;
      }
      ignoreHoverUntil = now() + 1000;
      if (!allowTap || event.isPrimary === false || contact) {
        cancelGesture();
        return;
      }
      contact = { ...point(event), id: event.pointerId, time: eventTime(event), moved: false };
    },
    pointerMove(event) {
      if (contact && contact.id === event.pointerId && distance(contact, point(event)) > 10) {
        contact.moved = true;
        previousTap = null;
      }
    },
    pointerUp(event) {
      if (event.pointerType !== 'touch') return;
      ignoreHoverUntil = now() + 1000;
      if (!contact || contact.id !== event.pointerId) return;
      const tap = { ...point(event), time: eventTime(event) };
      const valid = !contact.moved && tap.time >= contact.time && tap.time - contact.time <= 300 &&
        distance(contact, tap) <= 10;
      contact = null;
      if (!valid) {
        previousTap = null;
        return;
      }
      if (previousTap && tap.time >= previousTap.time &&
          tap.time - previousTap.time <= 350 && distance(previousTap, tap) <= 24) {
        previousTap = null;
        setRevealed(!revealed);
      } else {
        previousTap = tap;
      }
    },
    cancelGesture
  };
}
