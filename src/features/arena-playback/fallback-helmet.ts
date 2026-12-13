// Independent of the external sprite sheet so a failed request still leaves
// the same readable helmet in WebGL, the edge indicator and the seat viewer.
export const fallbackHelmet = [
  ["--pixel-black", "M7 2h10v2h3v3h2v9h-2v2h-3v1h3v2h1v3H3v-3h1v-2h3v-1H4v-2H2V7h2V4h3z"],
  ["--pixel-action", "M7 3h10v2h2v3H7v1H6v6H4v-2H3V8h2V5h2zM6 15h4v1h8v1H7zM5 20h14v4H5z"],
  ["--pixel-warning", "M14 3h2v5h-2zM4 10h2v3H4z"],
  ["--pixel-ink", "M8 4h4v1H8zM10 20h4v4h-4z"],
  ["--pixel-info", "M9 10h11v1H9zm1 1h2v2h-2zm6 0h2v2h-2z"],
] as const;
