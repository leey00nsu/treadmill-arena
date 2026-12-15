// The single home/arena stream also gates private UI outside its React tree.
let waiting = false;
const listeners = new Set<() => void>();

export const broadcastWaiting = () => waiting;

export function setBroadcastWaiting(next: boolean) {
  if (waiting === next) return;
  waiting = next;
  for (const listener of listeners) listener();
}

export function onBroadcastWaitChange(listener: () => void) {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}
