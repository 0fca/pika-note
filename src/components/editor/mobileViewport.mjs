// Geometry, not UA sniffing. Layout viewport may resize or remain fixed when IME opens.
export function viewportGeometry({ layoutHeight, innerHeight, height, width, left = 0, top = 0, scale = 1, baseline = height, mobile }) {
  const bottom = Math.max(0, layoutHeight - top - height);
  return { mobile, bottom, left, width, height,
    keyboard: mobile && Math.abs(scale - 1) < .05 && Math.max(bottom, baseline - height, innerHeight - height) > 100 };
}

export function createViewportTracker(win, update) {
  const query = win.matchMedia('(max-width: 767px), (pointer: coarse) and (max-width: 1024px)');
  const visual = win.visualViewport;
  let baseline = 0, previousWidth = 0, frame = 0;
  function read() {
    frame = 0;
    const height = visual?.height || win.innerHeight;
    const width = visual?.width || win.innerWidth;
    const layoutWidth = win.document.documentElement.clientWidth;
    if (layoutWidth !== previousWidth) { baseline = height; previousWidth = layoutWidth; }
    if (!win.document.activeElement?.isContentEditable) baseline = height;
    baseline = Math.max(baseline, height);
    update(viewportGeometry({ layoutHeight: win.document.documentElement.clientHeight,
      innerHeight: win.innerHeight, height, width, left: visual?.offsetLeft || 0,
      top: visual?.offsetTop || 0, scale: visual?.scale || 1, baseline, mobile: query.matches }));
  }
  function schedule() { if (!frame) frame = win.requestAnimationFrame(read); }
  win.addEventListener('resize', schedule);
  visual?.addEventListener('resize', schedule);
  visual?.addEventListener('scroll', schedule);
  query.addEventListener?.('change', schedule);
  read();
  return { destroy() {
    win.removeEventListener('resize', schedule);
    visual?.removeEventListener('resize', schedule);
    visual?.removeEventListener('scroll', schedule);
    query.removeEventListener?.('change', schedule);
    if (frame) win.cancelAnimationFrame(frame);
  } };
}
