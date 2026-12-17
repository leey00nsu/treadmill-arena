// Schedule from completion so a slow read never overlaps the next one.
export function pollHistory(load: (signal: AbortSignal) => Promise<void>, tab: EventTarget & { readonly hidden: boolean } = document) {
  let timer: ReturnType<typeof setTimeout> | undefined;
  let active: AbortController | undefined;

  async function tick() {
    if (tab.hidden) return;
    const controller = new AbortController();
    active = controller;
    try {
      await load(controller.signal);
    } finally {
      if (!controller.signal.aborted) {
        active = undefined;
        schedule();
      }
    }
  }

  function stop() {
    clearTimeout(timer);
    active?.abort();
  }

  function schedule() {
    stop();
    if (!tab.hidden) timer = setTimeout(tick, 5000);
  }

  tab.addEventListener("visibilitychange", schedule);
  schedule();
  return () => {
    tab.removeEventListener("visibilitychange", schedule);
    stop();
  };
}
