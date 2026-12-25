// The tape's expanded panel: a volume slider (easier to drag on a phone than the knob), the track list
// (click any row to play it directly), and the credit link back to the song's own page (the services ask for it).
// Most buttons (shuffle, view in editor, play) are keys on the recorder itself, see keys.js; picking a
// song from the list is the other way to change it now, alongside shuffle.
import { useEffect, useRef } from "react";

const Panel = ({ list, index, info, listOpen, volume, onVolume, onPick }) => {
  const url = list[index].url;
  // Keep the playing song in view when the list is long
  const current = useRef(null);
  useEffect(() => {
    if (listOpen && current.current) current.current.scrollIntoView({ block: "nearest" });
  }, [listOpen, index]);

  return (
    <div className="ae-tape-panel" role="group" aria-label="Music controls">
      <input type="range" className="ae-tape-vol" min="0" max="100" value={volume} aria-label="Volume"
        onChange={(e) => onVolume(Number(e.target.value))} />
      {listOpen && (
        <ol className="ae-tape-list" aria-label="Playlist, click a track to play it">
          {list.map((t, i) => (
            <li key={`${t.url}-${i}`} ref={i === index ? current : null}
              className={i === index ? "is-current" : undefined}>
              <button
                type="button"
                className="ae-tape-list-row"
                aria-current={i === index ? "true" : undefined}
                onClick={() => onPick(i)}
              >
                {t.title || `Track ${i + 1}`}
                {t.tag && <span className="ae-tape-tag">{t.tag}</span>}
              </button>
            </li>
          ))}
        </ol>
      )}
      <a className="ae-tape-credit" href={url} target="_blank" rel="noopener noreferrer">
        {info.title || "Open the song"}
      </a>
      {list[index].tag && <span className="ae-tape-tag">{list[index].tag}</span>}
    </div>
  );
};

export default Panel;
