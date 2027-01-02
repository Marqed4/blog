// The music tape: a cassette fixed at the bottom right that plays the links in tracks.json.
// It sits outside the routes in app.js, so the music keeps going when the page changes.
import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate } from "react-router-dom";
import { tracks } from "./tracks.js";
import { setNow } from "./nowplaying.js";
import { startScrollSounds } from "./sounds.js";
import { createPlayer, providerOf } from "./players.js";
import { randomEnergetic } from "./energetic.js";
import Shell from "./shell.js";
import Reel from "./reel.js";
import Screw from "./screw.js";
import Deck from "./deck.js";
import Knob from "./knob.js";
import Keys from "./keys.js";
import Panel from "./panel.js";

const SAVED = "ae-tape";
const read = () => { try { return JSON.parse(localStorage.getItem(SAVED)) || {}; } catch { return {}; } };

// Only tracks with a provider we can actually play. Built once at module load, not per render:
// tracks is already shuffled once per visit (tracks.js), so a new array every render would just
// break anything that depends on the list staying the same object.
const list = tracks.filter((t) => providerOf(t.url));

const Tape = () => {
  const saved = useRef(read()).current;
  // The list is shuffled on every visit (tracks.js), so a saved position would point at a different song
  const [index, setIndex] = useState(0);
  // First visit starts quiet (25 out of 100). After that the visitor's own volume is remembered.
  const [volume, setVolume] = useState(saved.volume ?? 25);
  // idle (never pressed), loading, playing, paused or error
  const [status, setStatus] = useState("idle");
  // True only right after the browser silently blocked autoplay on a freshly loaded
  // track (common, even from a real click, since the player itself only exists once an
  // async script load finishes). Cleared the moment a track actually starts playing, or
  // a track is picked again. Used to show an unmissable "tap play" hint instead of the
  // song just looking like it never changed.
  const [autoplayBlocked, setAutoplayBlocked] = useState(false);
  const [info, setInfo] = useState({});
  const [hover, setHover] = useState(false);
  const [focus, setFocus] = useState(false);
  const [expanded, setExpanded] = useState(false);
  const [listOpen, setListOpen] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [flash, setFlash] = useState(false);
  const [away, setAway] = useState(false);
  const [touched, setTouched] = useState(0);
  // The video plays over the cassette, except on Home where it can take the stage (slot, below)
  const onHome = useLocation().pathname === "/";
  const navigate = useNavigate();
  // Where the video sits on Home: a box over the intro in the stage, or null for the card by the cassette
  const [slot, setSlot] = useState(null);
  // Songs started by the Home 3D preview stay in the small card, so the stage is left to the 3D scene
  const [fromPreview, setFromPreview] = useState(false);
  const fromPreviewRef = useRef(false);
  fromPreviewRef.current = fromPreview;
  // Every place a person manually starts or changes a song calls this first, so the preview
  // flag and its ref (kept in sync for code that reads it synchronously) never drift apart.
  const clearPreview = () => { fromPreviewRef.current = false; setFromPreview(false); };
  // On narrow screens the stage is too small to share, so the video stays in the card by the cassette
  const [wide, setWide] = useState(() => typeof window === "undefined" || window.matchMedia("(min-width: 900px)").matches);
  useEffect(() => {
    const mq = window.matchMedia("(min-width: 900px)");
    const on = () => setWide(mq.matches);
    mq.addEventListener("change", on);
    return () => mq.removeEventListener("change", on);
  }, []);
  const wantSlot = onHome && wide && !fromPreview && (status === "playing" || status === "paused") && list.length > 0 && providerOf(list[index].url) === "youtube";
  const root = useRef(null);
  const toggleBtn = useRef(null);
  const video = useRef(null);
  const sound = useRef(null);
  const player = useRef(null);
  const run = useRef(0);
  const errors = useRef(0);
  const lastType = useRef("mouse");
  // Always holds the newest volume. A track that ends calls an old start(), so it reads this, not its own copy.
  const volumeNow = useRef(volume);
  volumeNow.current = volume;

  // Starts track i: removes the old player, builds the new one, and ignores late callbacks
  // from a track we already left (that is what the run number is for).
  const start = async (i) => {
    if (player.current) player.current.destroy();
    player.current = null;
    const mine = ++run.current;
    const guard = (fn) => (...a) => { if (mine === run.current) fn(...a); };
    setIndex(i);
    setInfo({});
    setStatus("loading");
    setAutoplayBlocked(false);
    const url = list[i].url;
    const on = {
      auto: 1,
      play: guard((m) => { errors.current = 0; setStatus("playing"); setAutoplayBlocked(false); setInfo({ title: list[i].title || m.title, art: m.art }); }),
      pause: guard(() => setStatus("paused")),
      blocked: guard(() => { setStatus("paused"); setAutoplayBlocked(true); }),
      buffer: guard(() => setStatus("loading")),
      end: guard(() => start(randomOther(i))),
      error: guard(() => setStatus("error")),
    };
    try {
      const p = await createPlayer(url, providerOf(url) === "youtube" ? video.current : sound.current, on);
      if (mine !== run.current) return p.destroy();
      player.current = p;
      p.setVolume(volumeNow.current);
    } catch (e) {
      if (mine === run.current) setStatus("error");
    }
  };

  // The play key: the first press loads the scripts, after that it pauses and resumes
  const press = () => {
    clearPreview();
    if (status === "idle" || status === "error") shuffle(true);
    else if (status === "playing") player.current.pause();
    else if (status === "paused") player.current.play();
  };
  // The deck's own keys: play starts or resumes, pause pauses. A key that is already down does nothing.
  const playKey = () => {
    clearPreview();
    if (status === "idle" || status === "error") shuffle(true);
    else if (status === "paused") player.current.play();
  };
  const pauseKey = () => { if (status === "playing") player.current.pause(); };
  // Left click on the cassette body pauses or resumes, and flashes a badge: two bars for pause, a triangle for play
  const [badge, setBadge] = useState(null);
  const bodyClick = (e) => {
    if (e.target.closest("button, input")) return;
    if (status === "playing" || status === "paused") setBadge({ n: Date.now(), pause: status === "playing" });
    press();
  };
  // Shuffle is the only way to change song. It picks a random track other than the current one and starts it
  // right away (the click must start the player, or the browser blocks autoplay). Meanwhile the label rolls
  // through random titles, slowing down, and the last one is the real pick.
  const [spin, setSpin] = useState(null);
  const spinTimer = useRef(0);
  const randomOther = (not) => {
    // While the Home preview owns the music, the next song also comes from the energetic list
    if (fromPreviewRef.current) {
      const url = randomEnergetic(list[not]?.url);
      const i = list.findIndex((t) => t.url === url);
      if (i !== -1) return i;
    }
    if (list.length < 2) return 0;
    let i = Math.floor(Math.random() * (list.length - 1));
    return i >= not ? i + 1 : i;
  };
  // The song the first press will play: the track flagged for today (December, or October 10), else the
  // first one in this visit's shuffled list. The label shows its name before anything is pressed.
  // Worked out on each render; it is only a short search through the list.
  const today = new Date();
  const flag = today.getMonth() === 11 ? "firstInDecember" : today.getMonth() === 9 && today.getDate() === 10 ? "firstOnOctober10" : "";
  const special = flag ? list.findIndex((track) => track[flag]) : -1;
  const firstPick = special !== -1 ? special : 0;
  // first is true only for the Play key's first press (it plays the song on the label). The
  // Shuffle key always changes song: before anything has played, "the current one" is the song on
  // the label, so it picks a different one (it used to replay the label's song, so the first
  // shuffle after the tape appeared seemed to do nothing)
  const shuffle = (first = false) => {
    const pick = first && status === "idle" ? firstPick : randomOther(status === "idle" ? firstPick : index);
    start(pick);
    clearTimeout(spinTimer.current);
    let step = 0;
    let last = -1;
    const flip = () => {
      if (step >= 12) { setSpin(null); return; }
      let n = step === 11 ? pick : Math.floor(Math.random() * list.length);
      if (n === last && step !== 11) n = (n + 1) % list.length; // never show the same title twice in a row
      last = n;
      setSpin({ n: step, text: list[n].title || `Track ${n + 1}` });
      // Each flip waits a little longer than the one before, so the roll slows to a stop
      spinTimer.current = setTimeout(flip, 45 + step * step * 2.4);
      step += 1;
    };
    flip();
  };
  useEffect(() => () => clearTimeout(spinTimer.current), []);

  // Other parts of the site can ask for a song by URL (the home preview sends one from energetic.js).
  // The event must come from a key press or click, or the browser blocks the sound.
  const startRef = useRef(start);
  startRef.current = start;
  useEffect(() => {
    const onAsk = (e) => {
      const i = list.findIndex((t) => t.url === e.detail?.url);
      if (i !== -1) { fromPreviewRef.current = true; setFromPreview(true); startRef.current(i); }
    };
    // tape:pause stops the song without a badge (the home preview sends it when stopped)
    const onPause = () => { if (player.current) player.current.pause(); };
    window.addEventListener("tape:play-url", onAsk);
    window.addEventListener("tape:pause", onPause);
    return () => {
      window.removeEventListener("tape:play-url", onAsk);
      window.removeEventListener("tape:pause", onPause);
    };
  }, []);

  // A track that fails is skipped after 3 seconds, unless every track has failed in a row
  useEffect(() => {
    if (status !== "error" || ++errors.current >= list.length) return undefined;
    const t = setTimeout(() => start(randomOther(index)), 3000);
    return () => clearTimeout(t);
  }, [status]); // eslint-disable-line react-hooks/exhaustive-deps

  // Loading that never ends (blocked embed, offline) becomes an error after 15 seconds
  useEffect(() => {
    if (status !== "loading") return undefined;
    const t = setTimeout(() => setStatus("error"), 15000);
    return () => clearTimeout(t);
  }, [status]);

  // Volume is remembered between visits
  useEffect(() => {
    if (player.current) player.current.setVolume(volume);
    // try/catch like the other storage calls: browsers that block site data throw here
    try { localStorage.setItem(SAVED, JSON.stringify({ volume })); } catch { /* not saved, still plays */ }
  }, [volume]);

  // A new title keeps the tape solid for 3 seconds so you can read it
  useEffect(() => {
    setFlash(true);
    const t = setTimeout(() => setFlash(false), 3000);
    return () => clearTimeout(t);
  }, [info.title]);

  // Dwelling on the tape for 200ms expands it, so a mouse sliding past does not pop it open
  useEffect(() => {
    if (!hover || expanded) return undefined;
    const t = setTimeout(() => setExpanded(true), 200);
    return () => clearTimeout(t);
  }, [hover, expanded]);

  // Collapses 1.5s after the mouse leaves (4s after a touch), never while it is in use
  const busy = dragging || listOpen;
  useEffect(() => {
    if (!expanded || busy || hover || focus) return undefined;
    const t = setTimeout(() => setExpanded(false), lastType.current === "touch" ? 4000 : 1500);
    return () => clearTimeout(t);
  }, [expanded, busy, hover, focus, touched]);

  // A volume drag counts as in use even if the pointer leaves the tape, until the button is released
  useEffect(() => {
    if (!dragging) return undefined;
    const stop = () => setDragging(false);
    window.addEventListener("pointerup", stop);
    window.addEventListener("pointercancel", stop);
    return () => { window.removeEventListener("pointerup", stop); window.removeEventListener("pointercancel", stop); };
  }, [dragging]);

  // A tap outside closes the controls. The reels also stop spinning while the tab is hidden.
  useEffect(() => {
    const outside = (e) => {
      if (root.current && !root.current.contains(e.target)) { setExpanded(false); setListOpen(false); }
    };
    const vis = () => setAway(document.hidden);
    document.addEventListener("pointerdown", outside);
    document.addEventListener("visibilitychange", vis);
    return () => { document.removeEventListener("pointerdown", outside); document.removeEventListener("visibilitychange", vis); };
  }, []);

  // Tells the page how tall the tape is, so the last line and footer links stay clear of it
  useEffect(() => {
    if (!root.current) return undefined;
    // The new value is written on the next frame: changing layout inside the observer's own
    // callback makes the browser report a "ResizeObserver loop" error
    let pending = 0;
    const watch = new ResizeObserver(([e]) => {
      cancelAnimationFrame(pending);
      pending = requestAnimationFrame(() => document.body.style.setProperty("--tape-clear", `${e.contentRect.height + 32}px`));
    });
    watch.observe(root.current);
    return () => { watch.disconnect(); cancelAnimationFrame(pending); document.body.style.removeProperty("--tape-clear"); };
  }, []); // list is fixed for the visit, so this only runs once

  // On Home the video takes exactly the checkered canvas box and the tiles slide below it (the body class below).
  // It needs a wide window and the top of the box clear of the navbar, or it stays a card by the cassette.
  useEffect(() => {
    if (!wantSlot) { setSlot(null); return undefined; }
    const place = () => {
      const stage = document.querySelector(".home-content");
      const nav = document.querySelector(".ae-top-nav");
      const r = stage && stage.getBoundingClientRect();
      let next = null;
      if (r && window.innerWidth > 980) {
        // The canvas size comes from the stage CSS (its ::before box), and it is centered in the stage
        const cs = getComputedStyle(stage, "::before");
        let width = parseFloat(cs.width);
        let height = parseFloat(cs.height);
        if (cs.boxSizing === "content-box") { width += 2 * parseFloat(cs.borderLeftWidth); height += 2 * parseFloat(cs.borderTopWidth); }
        const top = Math.round(r.top + (r.height - height) / 2);
        const left = Math.round(r.left + (r.width - width) / 2);
        width = Math.round(width);
        height = Math.round(height);
        const navBottom = nav ? nav.getBoundingClientRect().bottom + 8 : 0;
        if (width >= 200 && height >= 200 && top >= navBottom) next = { top, left, width, height };
        // The stage grows so the tile row (82px tall, 7% from the bottom) sits below the canvas, not on it
        document.body.style.setProperty("--home-stage-min", Math.max(560, Math.ceil((104 + height / 2) / 0.43)) + "px");
      }
      // Only change state when the box really moved, so scrolling does not re-render for nothing
      setSlot((old) => (old && next && old.top === next.top && old.left === next.left && old.width === next.width && old.height === next.height) || (!old && !next) ? old : next);
    };
    // Checked every frame, so the box follows the stage while it grows and while the page scrolls
    let frame = requestAnimationFrame(function loop() { place(); frame = requestAnimationFrame(loop); });
    return () => { cancelAnimationFrame(frame); document.body.style.removeProperty("--home-stage-min"); };
  }, [wantSlot]);

  // Tells the Home page to slide its tiles out of the way while the video is in the stage
  const inSlot = !!slot;
  useEffect(() => {
    document.body.classList.toggle("has-home-video", inSlot);
    return () => document.body.classList.remove("has-home-video");
  }, [inSlot]);

  // Unmounting stops the music and removes the player
  useEffect(() => () => { run.current++; if (player.current) player.current.destroy(); }, []);

  // Space bar pauses or resumes the song, but only when focus is not on a field, button, link or slider
  const spaceAct = useRef(null);
  spaceAct.current = () => {
    if (status !== "playing" && status !== "paused") return false;
    setBadge({ n: Date.now(), pause: status === "playing" });
    press();
    return true;
  };
  useEffect(() => {
    const onKey = (e) => {
      if (e.code !== "Space" || e.repeat || e.ctrlKey || e.metaKey || e.altKey || e.shiftKey || e.defaultPrevented) return;
      const el = e.target;
      if (el && el.closest && el.closest('input, textarea, select, button, a, summary, [contenteditable], [role="button"], [role="slider"]')) return;
      if (spaceAct.current()) e.preventDefault();
    };
    document.addEventListener("keydown", onKey);
    return () => document.removeEventListener("keydown", onKey);
  }, []);

  // Scroll and click sounds, switched by the Sound button in the navbar
  useEffect(() => startScrollSounds(), []);

  // Tell the Home timeline which song is on, and clear it when the tape goes away
  useEffect(() => { setNow({ title: info.title || "", playing: status === "playing" }); }, [info.title, status]);
  useEffect(() => () => setNow({ title: "", playing: false }), []);

  if (!list.length) return null;

  // Which look wins when several apply, strongest first. Only "idle" fades the tape.
  const playing = status === "playing";
  const look = status === "error" ? "error" : status === "loading" ? "loading" : busy ? "busy"
    : hover || focus ? "solid" : !playing ? "paused" : flash ? "changed" : "idle";
  const shown = expanded || status === "error";
  const isVideo = status !== "idle" && providerOf(list[index].url) === "youtube";
  const over = isVideo && !slot;
  // The editor key only works while the video card is over the cassette
  const canEdit = over;
  // The list key opens the controls panel too, because the list lives in it
  const toggleList = () => { if (!shown) { setExpanded(true); setListOpen(true); } else setListOpen(!listOpen); };
  const toEditor = () => navigate("/", { state: { tab: "composition" } });
  // The song line: the roll while shuffling, then the status, then the title. idleText is what shows before the first press.
  // Written as guard clauses (one case per line) instead of a nested ternary chain, so a new
  // status can be added without re-reading the whole expression to find the right spot.
  const titleFor = (idleText) => {
    if (spin) return spin.text;
    if (status === "error") return "Can't play this. Skipping";
    if (status === "loading") return list[index]?.title || "Loading";
    if (status === "idle") return idleText;
    const name = info.title || list[index]?.title || "";
    // A blocked autoplay shows a direct, impossible-to-miss "tap play" hint right where the
    // visitor is already looking, instead of the song just silently looking unchanged.
    return autoplayBlocked ? `${name}, tap play` : name;
  };
  // The label always shows a song name. Before the first press it names the song that press will
  // play (firstPick). The cassette art's own fade (look "idle") only affects the drawing's opacity.
  const label = status === "idle" && !spin ? list[firstPick]?.title || "" : titleFor("");
  // Starts track i after a manual pick from the list, clearing the Home-preview flag
  // (the same way the shuffle key already does) so the stage goes back to the player.
  const pick = (i) => { clearPreview(); start(i); };

  // Escape closes the controls and puts focus back on the toggle
  const keys = (e) => {
    if (e.key === "Escape" && shown) { setExpanded(false); setListOpen(false); toggleBtn.current?.focus(); }
  };
  // The deck (knob and keys) and the real controls laid over it are the same on the cassette and on the deck strip
  const deckDrawing = <Deck><Knob volume={volume} /><Keys shuffling={!!spin} listOpen={listOpen} playing={playing} paused={status === "paused"} editor={canEdit} /></Deck>;
  const deckControls = (
    <>
      <input type="range" className="ae-tape-knob" min="0" max="100" value={volume} aria-label="Volume"
        onChange={(e) => setVolume(Number(e.target.value))} onPointerDown={() => setDragging(true)} />
      <button type="button" className="ae-tape-shuffle" aria-label="Shuffle, play a random track" onClick={() => { clearPreview(); shuffle(); }} />
      <button type="button" className="ae-tape-list-key" aria-label="Track list" aria-expanded={shown && listOpen} onClick={toggleList} />
      <button type="button" className="ae-tape-editor" aria-label="View in editor" disabled={!canEdit} onClick={toEditor} />
      <button type="button" className="ae-tape-pause" aria-label="Pause" aria-pressed={status === "paused"} onClick={pauseKey} />
      <button type="button" className={`ae-tape-play${autoplayBlocked ? " needs-tap" : ""}`} aria-label="Play" aria-pressed={playing} onClick={playKey} />
    </>
  );
  const classes = ["ae-site ae-tape", `is-${look}`, spin && "is-shuffling", isVideo && "is-video", over && "is-over", !onHome && "is-deck", slot && "is-home-slot", playing && "is-playing", away && "is-away"];

  // Layout, top to bottom: YouTube card, SoundCloud player (hidden), screen reader line, controls
  // panel (only when expanded), then the cassette: the drawing with the real controls over it.
  return (
    <div className={classes.filter(Boolean).join(" ")} ref={root} onKeyDown={keys}
      onPointerDown={(e) => { lastType.current = e.pointerType; setTouched((n) => n + 1); }}>
      <div className="ae-tape-video" ref={video} style={slot || undefined} />
      <div ref={sound} />
      <p className="ae-tape-live" role="status" aria-live="polite">{info.title ? `Now playing: ${info.title}` : ""}</p>
      {shown && (
        <Panel list={list} index={index} info={info} listOpen={listOpen} volume={volume} onVolume={setVolume} onPick={pick} />
      )}
      {!onHome && (
        <div className="ae-tape-deck">
          <p className="ae-tape-deck-title">{titleFor(list[firstPick]?.title || "vibes & scores")}</p>
          <div className="ae-tape-deckbar">
            <div className="ae-tape-deckinner">
              <svg viewBox="0 0 264 196" aria-hidden="true">{deckDrawing}</svg>
              {deckControls}
            </div>
          </div>
        </div>
      )}
      {onHome && <div className="ae-tape-frame" onClick={bodyClick}
        onPointerEnter={(e) => { if (e.pointerType !== "touch") setHover(true); }} onPointerLeave={() => setHover(false)}
        onFocus={(e) => { if (e.target.matches(":focus-visible")) setFocus(true); }}
        onBlur={(e) => { if (!e.currentTarget.contains(e.relatedTarget)) setFocus(false); }}>
        <svg viewBox="0 0 264 196" aria-hidden="true">
          <Shell><Reel cx={76} /><Reel cx={188} /></Shell>
          <Screw cx={20} cy={20} angle={0} /><Screw cx={244} cy={20} angle={35} />
          <Screw cx={20} cy={116} angle={-20} /><Screw cx={244} cy={116} angle={70} />
          {deckDrawing}
        </svg>
        {badge && (
          <span key={badge.n} className={badge.pause ? "ae-tape-flash is-pause" : "ae-tape-flash"} aria-hidden="true">
            <i /><i />
          </span>
        )}
        <span className="ae-tape-title">
          <button
            type="button"
            className="ae-tape-title-btn"
            aria-label={label ? `Now playing: ${label}. Open track list` : "Open track list"}
            aria-expanded={shown && listOpen}
            onClick={() => { setExpanded(true); setListOpen(true); }}
          >
            <span key={spin ? spin.n : label} className={spin ? "ae-tape-spin" : label ? "ae-tape-land" : undefined}>{label}</span>
          </button>
        </span>
        <button type="button" className="ae-tape-toggle" ref={toggleBtn} aria-expanded={shown} aria-label="Music tape controls"
          onClick={() => setExpanded(!shown)} />
        {deckControls}
      </div>}
    </div>
  );
};

export default Tape;
