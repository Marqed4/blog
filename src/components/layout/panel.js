// The tape's expanded controls: play or pause, shuffle, the track list (to look at, not to pick from), a Skip
// button for errors, and the credit link back to the song's own page (the services ask for it).
// Shuffle is the only way to change song, so the list has no buttons. It only shows what is playing.
import { useEffect, useRef } from "react";

const Panel = ({ list, index, info, listOpen, error, playing, volume, on }) => {
  const url = list[index].url;
  const service = /soundcloud/.test(url) ? "SoundCloud" : "YouTube";
  // Keep the playing song in view when the list is long
  const current = useRef(null);
  useEffect(() => {
    if (listOpen && current.current) current.current.scrollIntoView({ block: "nearest" });
  }, [listOpen, index]);

  return (
    <div className="ae-tape-panel" role="group" aria-label="Music controls">
      <div className="ae-tape-row">
        <button type="button" className="ae-button ae-button--small" onClick={on.play}>{playing ? "Pause" : "Play"}</button>
        <button type="button" className="ae-button ae-button--small" aria-label="Shuffle, play a random track" onClick={on.shuffle}>Shuffle</button>
        <button type="button" className="ae-button ae-button--small" aria-expanded={listOpen} onClick={on.list}>List</button>
        {on.editor && <button type="button" className="ae-button ae-button--small" onClick={on.editor}>View in editor</button>}
        {error && <button type="button" className="ae-button ae-button--small" onClick={on.shuffle}>Skip</button>}
      </div>
      <input type="range" className="ae-tape-vol" min="0" max="100" value={volume} aria-label="Volume"
        onChange={(e) => on.volume(Number(e.target.value))} />
      {listOpen && (
        <ol className="ae-tape-list" aria-label="Playlist, shuffle picks the song">
          {list.map((t, i) => (
            <li key={`${t.url}-${i}`} ref={i === index ? current : null}
              className={i === index ? "is-current" : undefined} aria-current={i === index ? "true" : undefined}>
              {t.title || `Track ${i + 1}`}
              {t.tag && <span className="ae-tape-tag">{t.tag}</span>}
            </li>
          ))}
        </ol>
      )}
      <a className="ae-tape-credit" href={url} target="_blank" rel="noopener noreferrer">
        {info.title || "Open the song"} on {service}
      </a>
      {list[index].tag && <span className="ae-tape-tag">{list[index].tag}</span>}
    </div>
  );
};

export default Panel;
