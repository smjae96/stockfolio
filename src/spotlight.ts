// Leave only the actual on-screen control and the guide interactive.
function isolate(target: HTMLElement, guide: HTMLElement) {
  const hidden: HTMLElement[] = [];
  for (let node = target; node.parentElement; node = node.parentElement) {
    for (const sibling of node.parentElement.children) {
      if (
        sibling instanceof HTMLElement &&
        sibling !== node &&
        !sibling.contains(guide) &&
        !sibling.inert
      ) {
        hidden.push(sibling);
        sibling.inert = true;
      }
    }
    if (node.parentElement.contains(guide)) break;
  }
  return () =>
    hidden.forEach((el) => {
      el.inert = false;
    });
}

const clamp = (n: number, a: number, b: number) => Math.max(a, Math.min(b, n));

// Follow the real element, including late font loads and the mobile keyboard.
export function spotlight(
  target: HTMLElement,
  guide: HTMLElement,
  panel: HTMLElement,
) {
  const restore = isolate(target, guide);
  const viewport = window.visualViewport;
  const gap = 19,
    pad = 6,
    edge = 12;
  let frame = 0;
  function place() {
    frame = 0;
    const width = viewport?.width ?? document.documentElement.clientWidth;
    const height = viewport?.height ?? window.innerHeight;
    const top = viewport?.offsetTop ?? 0;
    const left = viewport?.offsetLeft ?? 0;
    const bottom = top + height;
    panel.style.width = Math.min(342, width - 2 * edge) + "px";
    const desired = Math.min(panel.scrollHeight, height - 2 * edge - gap);
    let rect = target.getBoundingClientRect();
    const room = height - rect.height - gap - 2 * edge;
    const space = Math.min(desired, Math.max(0, room));
    const above = rect.top - top - edge - gap;
    const below = bottom - rect.bottom - edge - gap;

    if (
      rect.top < top + edge ||
      rect.bottom > bottom - edge ||
      Math.max(above, below) < space - 1
    ) {
      const destination = top + edge + Math.max(0, room - space) / 3;
      window.scrollBy({ top: rect.top - destination, behavior: "instant" });
      rect = target.getBoundingClientRect();
    }
    const belowSpace = bottom - rect.bottom - gap - edge;
    const aboveSpace = rect.top - top - gap - edge;
    const over = belowSpace < desired && aboveSpace > belowSpace;
    const middle = rect.left + rect.width / 2;
    const w = panel.offsetWidth;
    const x = clamp(middle - w / 2, left + edge, left + width - edge - w);
    const available = Math.max(80, Math.floor(over ? aboveSpace : belowSpace));
    panel.style.maxHeight = available + "px";
    const y = over ? rect.top - gap - panel.offsetHeight : rect.bottom + gap;
    panel.style.left = x + "px";
    guide.style.setProperty("--panel-x", x + "px");
    panel.style.top =
      clamp(y, top + edge, bottom - panel.offsetHeight - edge) + "px";
    guide.dataset.side = over ? "above" : "below";
    guide.style.setProperty("--pointer", clamp(middle - x, 20, w - 20) + "px");
    guide.style.setProperty("--x", rect.left - pad + "px");
    guide.style.setProperty("--y", rect.top - pad + "px");
    guide.style.setProperty("--w", rect.width + pad * 2 + "px");
    guide.style.setProperty("--h", rect.height + pad * 2 + "px");
  }
  function update() {
    if (!frame) frame = requestAnimationFrame(place);
  }
  place();
  const observer = new ResizeObserver(update);
  for (const el of [target, panel, document.body]) observer.observe(el);
  window.addEventListener("scroll", update, true);
  window.addEventListener("resize", update);
  viewport?.addEventListener("scroll", update);
  viewport?.addEventListener("resize", update);
  return () => {
    observer.disconnect();
    window.removeEventListener("scroll", update, true);
    window.removeEventListener("resize", update);
    viewport?.removeEventListener("scroll", update);
    viewport?.removeEventListener("resize", update);
    cancelAnimationFrame(frame);
    restore();
  };
}
