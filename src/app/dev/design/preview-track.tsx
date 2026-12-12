import { PixelArt } from "@/shared/ui/pixel/pixel-assets";
import { RacerArt, roster } from "./racers";
import styles from "./effects-showcase.module.css";

// Static scenery for the effect preview. Keep the HUD outside the shake layer.
function Stadium() {
  return (
    <svg width="100%" height="100%" viewBox="0 0 480 200" preserveAspectRatio="none"
      shapeRendering="crispEdges" aria-hidden="true">
      <defs>
        <pattern id="stands" patternUnits="userSpaceOnUse" width="54" height="19">
          <path fill="#292525" d="M0 0h54v19H0z" />
          <path fill="#cf8762" d="M1 5h6v6H1zm28 1h6v5h-6zm12-3h6v7h-6z" />
          <path fill="#ffe197" d="M10 4h6v6h-6zm10 3h5v4h-5zm29 1h4v4h-4z" />
          <path fill="#f16350" d="M0 4h7v2H0zm9 7h8v4H9zm19-7h8v3h-8zm20 8h6v3h-6z" />
          <path fill="#764a44" d="M11 2h5v3h-5zm8 3h7v3h-7zm20-4h9v4h-9zm-9 10h6v5h-6z" />
          <path fill="#40bbbe" d="M0 11h8v5H0zm17-7h2v6h-2zm21 6h9v5h-9z" />
          <path fill="#dfaa30" d="M19 11h7v4h-7zm20-5h2v4h-2zm8 0h2v4h-2z" />
          <path fill="#110e0d" d="M0 15h54v3H0z" />
        </pattern>
        <pattern id="hazard" width="22" height="18" patternUnits="userSpaceOnUse">
          <path fill="#171514" d="M0 0h22v18H0z" />
          <path fill="#ffc137" d="M0 18 11 0h11L11 18z" />
        </pattern>
        <pattern id="grid" width="10" height="10" patternUnits="userSpaceOnUse">
          <path fill="#d2cab7" d="M0 0h5v5H0zm5 5h5v5H5z" />
        </pattern>
        <pattern id="belt" width="16" height="8" patternUnits="userSpaceOnUse">
          <path fill="#4e4948" d="M0 0h16v8H0z" />
          <path fill="#595352" d="M0 0h16v1H0zm0 4h16v1H0z" />
        </pattern>
        <g id="light">
          <path fill="#171415" stroke="#5b5555" strokeWidth="2" d="M-18-8h36V8h-36z" />
          <path stroke="#fffbde" strokeWidth="5" strokeDasharray="6 2" d="M-15-3h31m-31 6h31" />
          <path fill="#ffedb4" opacity=".09" d="M-15 6h30l51 100H-50z" />
        </g>
        <g id="bleachers">
          <g transform="skewY(12)">
            <path fill="#373033" d="M0 0h160v5H0zm0 9h160v8H0z" />
            <path fill="url(#stands)" d="M0 18h160v54H0z" />
            <path fill="#131212" d="M0 72h160v28H0z" />
            <path fill="#bd4030" d="M0 74h160v13H0z" />
            <path fill="#ff9872" d="M0 74h160v2H0z" />
            <path fill="url(#grid)" d="M0 76h42v10H0zm91 0h42v10H91z" />
            <path fill="#ffce72" d="M48 77h8l4 4-4 4h-8l4-4zm13 0h8l4 4-4 4h-8l4-4zm13 0h8l4 4-4 4h-8l4-4z" />
            <path fill="url(#hazard)" d="M0 97h140v10H0z" />
          </g>
          <use href="#light" transform="translate(24 10) rotate(12)" />
          <use href="#light" transform="translate(106 24) rotate(12) scale(.72)" />
          <path fill="#161415" d="M0 111 160 87v113H0z" />
          <path fill="#433d3a" d="M0 116 139 88l-8 11L0 135zm0 28 130-39-12 19L0 172z" />
          <path fill="url(#hazard)" d="M0 153 90 119l-7 10L0 168z" />
          <path fill="#141313" d="M144 60h20L4 200h-4v-25z" />
          <path fill="#746b69" d="M146 61h14L0 197v-16z" />
          <path fill="#ed4a32" d="M149 62h9L0 196v-10z" />
          <path fill="#ffdf91" d="M152 62h3L0 192v-3z" />
          <path fill="#232323" d="M110 88h8v8h-8zm-58 47h12v12H52z" />
          <path fill="#bdb4a2" d="M111 89h5v4h-5zm-57 48h7v6h-7z" />
        </g>
      </defs>
      <path fill="#191718" d="M0 0h480v200H0z" />
      <path fill="#31272a" d="M96 35h288v42H96z" />
      <path fill="url(#grid)" d="M112 47h256v12H112z" />
      <path fill="url(#belt)" d="M153 64h174L480 200H0z" />
      <path fill="#ffffff0d" d="M185 64h38l-34 136H85zm72 0h38l100 136H291z" />
      <path stroke="#bdb4a2" strokeWidth="2" strokeDasharray="12 10" opacity=".58"
        d="M205 66 138 200m102-134v134m35-134 67 134" />
      <path fill="url(#grid)" opacity=".74" d="M74 135h332l10 10H64z" />
      <use href="#bleachers" />
      <use href="#bleachers" transform="translate(480 0) scale(-1 1)" />
      <path fill="#090909" d="M165 0h150v62H165z" />
      <path fill="#827f76" d="M168 2h144v57H168z" />
      <path fill="#181515" d="M170 4h140v53H170z" />
      <path fill="url(#hazard)" d="M170 51h140v4H170z" />
      <path fill="#ffe395" d="M141 8h2v8h-2zm-3 3h8v2h-8zm195 11h2v8h-2zm-3 3h8v2h-8z" />
    </svg>
  );
}

const lanes = [
  [4, 38, 51, 9], [3, 60, 55, 10], [2, 47, 74, 15], [1, 72, 87, 17], [0, 28, 94, 18],
] as const;

export function PreviewTrack({ idle }: { idle: boolean }) {
  return (
    <>
      <Stadium />
      <PixelArt name="header" label="" className={styles.billboard} />
      {lanes.map(([index, left, bottom, width]) => (
        <div key={index} className={styles.runner}
          style={{ left: left + "%", bottom: 100 - bottom + "%", width: width + "%" }}>
          {idle && index < 2 && <span className={styles.tag}>{index + 1} {roster[index].name}</span>}
          <RacerArt racer={roster[index]} />
        </div>
      ))}
    </>
  );
}
