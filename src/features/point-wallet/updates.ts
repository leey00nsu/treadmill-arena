// Broadcast invalidations only. Each tab reads its own authenticated snapshot.
let sender: string | undefined;

export function pointsChanged(source: "claim" | "bet", broadcast = true) {
  window.dispatchEvent(new Event("arena-" + source));
  if (broadcast && window.BroadcastChannel) {
    const channel = new BroadcastChannel("arena-points");
    sender ??= crypto.randomUUID();
    channel.postMessage({ sender });
    channel.close();
  }
}

export function watchPoints(source: "claim" | "bet", refresh: () => void) {
  const channel = window.BroadcastChannel ? new BroadcastChannel("arena-points") : null;
  channel?.addEventListener("message", event => {
    // 같은 창에서는 위의 직접 이벤트만 처리한다.
    if (!sender || event.data?.sender !== sender) refresh();
  });
  window.addEventListener("arena-" + source, refresh);
  return () => {
    channel?.close();
    window.removeEventListener("arena-" + source, refresh);
  };
}

// A wallet read can be the first place a replaced or expired session is detected.
export function walletSession(scope?: string) {
  window.dispatchEvent(new CustomEvent("arena-wallet-session", { detail: { scope } }));
}

export function watchWalletSession(check: (scope?: string) => void) {
  function onRead(event: Event) {
    check((event as CustomEvent<{ scope?: string }>).detail.scope);
  }
  window.addEventListener("arena-wallet-session", onRead);
  return () => window.removeEventListener("arena-wallet-session", onRead);
}
