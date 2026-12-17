// Only the guarded panel installs an observer. Never pass a stream payload,
// URL, user input or exception across this boundary.
type Signal = "connect" | "receive" | "retry" | "disconnect" | "loading" | "ready" | "error" |
  "music" | "speech" | "mute" | "audioError" | "frame" | "offset";
type Observer = (signal: Signal, value?: number) => void;
let observer: Observer | undefined;

export function observePlayback(next: Observer) {
  observer = next;
  return () => { if (observer === next) observer = undefined; };
}

export function reportPlayback(signal: Signal, value?: number) {
  observer?.(signal, value);
}
