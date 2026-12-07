// The deck keys, drawn in one row: shuffle, list and view in editor (small gray keys), then pause and play
// (chunky square keys in the theme color, each with a notch cut out of its top left corner, like a real deck key).
// Each key is two flat shades with no outline: a lighter top face over a darker front edge. A key drops 2.5px while it is "down". Like a real tape deck, play
// stays down while music plays and pause stays down while it is paused, so one is always up when the other is down.
// Shuffle drops while the title rolls, list while the list is open, and the editor key is dimmed when there
// is no video to show. This only draws. The real controls are the buttons laid over it (see tape.js and tape.css).
const KEYS = [
  { id: "shuffle", x: 80, y: 147, w: 32, h: 22 },
  { id: "list", x: 117, y: 147, w: 32, h: 22 },
  { id: "editor", x: 154, y: 147, w: 32, h: 22 },
  { id: "pause", x: 191, y: 145, w: 26, h: 26 },
  { id: "play", x: 222, y: 145, w: 26, h: 26 },
];

// The little pictures on the keys, centered on cx. Every key's middle is at y = 158.
const icon = (id, cx) => {
  if (id === "shuffle") return (
    <g fill="none" stroke="#fff" strokeOpacity=".92" strokeWidth="1.8" strokeLinecap="round" strokeLinejoin="round">
      <path d={`M${cx - 8} 162 H${cx - 4} C${cx - 1} 162 ${cx} 154 ${cx + 3} 154 H${cx + 5}`} />
      <path d={`M${cx - 8} 154 H${cx - 4} C${cx - 1} 154 ${cx} 162 ${cx + 3} 162 H${cx + 5}`} />
      <path d={`M${cx + 4} 151.5 L${cx + 9} 154 L${cx + 4} 156.5 Z`} fill="#fff" fillOpacity=".92" />
      <path d={`M${cx + 4} 159.5 L${cx + 9} 162 L${cx + 4} 164.5 Z`} fill="#fff" fillOpacity=".92" />
    </g>
  );
  if (id === "list") return (
    <g stroke="#fff" strokeOpacity=".92" strokeWidth="1.8" strokeLinecap="round">
      <path d={`M${cx - 3} 153 H${cx + 8} M${cx - 3} 158 H${cx + 8} M${cx - 3} 163 H${cx + 8}`} />
      <path d={`M${cx - 8} 153 H${cx - 7} M${cx - 8} 158 H${cx - 7} M${cx - 8} 163 H${cx - 7}`} />
    </g>
  );
  if (id === "editor") return (
    <g fill="none" stroke="#fff" strokeOpacity=".92" strokeWidth="1.6" strokeLinejoin="round">
      <rect x={cx - 8} y="152" width="16" height="12" rx="2" />
      <path d={`M${cx - 8} 156 H${cx + 8}`} />
    </g>
  );
  if (id === "pause") return (
    <g fill="#fff" fillOpacity=".92">
      <rect x={cx - 6} y="152" width="4" height="12" rx="1" />
      <rect x={cx + 2} y="152" width="4" height="12" rx="1" />
    </g>
  );
  return <path d={`M${cx - 4} 152 L${cx - 4} 164 L${cx + 6} 158 Z`} fill="#fff" fillOpacity=".92" />;
};

// The shape of a key's top face as polygon points. "notch" cuts the top left corner off.
// The face is drawn with a same-colored stroke so the corners come out slightly rounded.
const face = (x, y, w, h, notch) => {
  const n = notch ? 8 : 1;
  return `${x + n},${y + 1} ${x + w - 1},${y + 1} ${x + w - 1},${y + h - 1} ${x + 1},${y + h - 1} ${x + 1},${y + n}`;
};

const Keys = ({ shuffling, listOpen, playing, paused, editor }) => {
  const down = { shuffle: shuffling, list: listOpen, editor: false, pause: paused, play: playing };
  return (
    <>
      {KEYS.map(({ id, x, y, w, h }) => {
        const chunky = id === "play" || id === "pause";
        const tone = chunky ? "ae-tape-hot" : "ae-tape-gray";
        return (
          <g key={id} opacity={id === "editor" && !editor ? 0.35 : 1}>
            <rect x={x - 1} y={y + 1} width={w + 2} height={h + 4} rx="5" className="ae-tape-well" />
            <g className={down[id] ? "ae-tape-key is-down" : "ae-tape-key"}>
              <polygon points={face(x, y + 3, w, h - 3, chunky)} className={`${tone}-side`} strokeWidth="2" strokeLinejoin="round" />
              <polygon points={face(x, y, w, h - 3, chunky)} className={`${tone}-top`} strokeWidth="2" strokeLinejoin="round" />
              <g transform="translate(0 -1.5)">{icon(id, x + w / 2)}</g>
            </g>
          </g>
        );
      })}
    </>
  );
};

export default Keys;
