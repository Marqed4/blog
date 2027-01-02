// Loads the YouTube and SoundCloud player scripts the first time a track is played, and wraps
// both in the same small set of calls (play, pause, volume, destroy) so tape.js never cares which.

// One script tag per service, added only once, and only when the first Play is pressed
const scripts = {};
const loadScript = (src) => {
  if (!scripts[src]) {
    scripts[src] = new Promise((resolve, reject) => {
      const tag = document.createElement("script");
      tag.src = src;
      tag.async = true;
      tag.onload = resolve;
      tag.onerror = () => reject(new Error("script blocked"));
      document.head.appendChild(tag);
    });
  }
  return scripts[src];
};

// YouTube calls this global function when its script is ready, so wait for it
const loadYouTube = () => new Promise((resolve, reject) => {
  if (window.YT && window.YT.Player) return resolve(window.YT);
  window.onYouTubeIframeAPIReady = () => resolve(window.YT);
  return loadScript("https://www.youtube.com/iframe_api").catch(reject);
});

// "youtube" or "soundcloud", guessed from the link host. Anything else is null.
export const providerOf = (url) => {
  if (/^https?:\/\/([\w-]+\.)?(youtube\.com|youtu\.be)\//.test(url)) return "youtube";
  return /^https?:\/\/([\w-]+\.)?soundcloud\.com\//.test(url) ? "soundcloud" : null;
};

const youtubeId = (url) => (url.match(/(?:v=|youtu\.be\/|embed\/|shorts\/)([\w-]{11})/) || [])[1];

// YouTube: its player has to stay visible, at least 200px tall, with nothing on top (their rules)
const youtube = async (url, host, on) => {
  const YT = await loadYouTube();
  const mount = host.appendChild(document.createElement("div"));
  const id = youtubeId(url);
  let ready;
  const whenReady = new Promise((resolve) => { ready = resolve; });
  // Some videos (often official music-label uploads) are not allowed to play inside another
  // site at all. YouTube shows its own "Watch on YouTube" card and, unhelpfully, reports
  // nothing: no onError, and the state stays -1 (unstarted) forever, even after playVideo().
  // Without this watchdog the tape sits on a song that can never play and never skips on.
  // A real start (playing, paused or buffering) cancels it.
  const UNSTARTED = -1;
  let watchdog = 0;
  const stopWatchdog = () => { clearTimeout(watchdog); watchdog = 0; };
  const startWatchdog = () => {
    stopWatchdog();
    watchdog = setTimeout(() => {
      let state = UNSTARTED;
      try { state = player.getPlayerState(); } catch { /* player already gone */ }
      if (state === UNSTARTED) on.error();
    }, 4000);
  };
  const player = new YT.Player(mount, {
    width: "100%", height: "100%", videoId: id,
    // No control bar, keyboard keys or fullscreen button inside the card. The tape's own keys do it.
    playerVars: { autoplay: on.auto ? 1 : 0, playsinline: 1, rel: 0, controls: 0, disablekb: 1, fs: 0, iv_load_policy: 3 },
    events: {
      onReady: () => { ready(); startWatchdog(); },
      // The browser often blocks autoplay-with-sound on a freshly created iframe, even
      // right after a real click, because the click happened on the parent page and the
      // player itself only exists once an async script/API load finishes, by which point
      // the browser no longer counts it as "from" that click. This is a distinct signal
      // from a real pause, so tape.js can show a clear "tap play" hint instead of the
      // song silently looking like it never changed. It also means the video is simply
      // waiting for a tap, which is a legitimate state, so the unplayable watchdog stands
      // down here and starts again on that tap (see play below).
      onAutoplayBlocked: () => { stopWatchdog(); on.blocked(); },
      onError: () => { stopWatchdog(); on.error(); },
      onStateChange: (e) => {
        if (e.data !== UNSTARTED) stopWatchdog();
        if (e.data === 1) {
          on.play({ title: player.getVideoData().title, art: `https://i.ytimg.com/vi/${id}/hqdefault.jpg` });
        } else if (e.data === 2) on.pause();
        else if (e.data === 0) on.end();
        else if (e.data === 3) on.buffer();
      },
    },
  });
  // The player has no destroy before it is ready, so then we just empty the card
  return {
    // A tap on Play is also a fresh chance for the video to start, so the watchdog runs again
    play: () => whenReady.then(() => { startWatchdog(); player.playVideo(); }),
    pause: () => whenReady.then(() => { stopWatchdog(); player.pauseVideo(); }),
    setVolume: (v) => whenReady.then(() => player.setVolume(v)),
    destroy: () => {
      stopWatchdog();
      return player.destroy ? player.destroy() : host.replaceChildren();
    },
  };
};

// SoundCloud: the widget is an iframe we keep out of sight. The tape shows the credit link instead.
const soundcloud = async (url, host, on) => {
  await loadScript("https://w.soundcloud.com/player/api.js");
  const frame = host.appendChild(document.createElement("iframe"));
  frame.className = "ae-tape-sc";
  frame.allow = "autoplay";
  frame.title = "SoundCloud player";
  frame.src = `https://w.soundcloud.com/player/?url=${encodeURIComponent(url)}&auto_play=${on.auto}&show_comments=false&hide_related=true`;
  const widget = window.SC.Widget(frame);
  const E = window.SC.Widget.Events;
  const whenReady = new Promise((resolve) => widget.bind(E.READY, resolve));
  widget.bind(E.PLAY, () => widget.getCurrentSound((s) => on.play({
    title: s && s.title,
    art: s && s.artwork_url && s.artwork_url.replace("-large", "-t500x500"),
  })));
  widget.bind(E.PAUSE, () => on.pause());
  widget.bind(E.FINISH, () => on.end());
  widget.bind(E.ERROR, () => on.error());
  return {
    play: () => whenReady.then(() => widget.play()),
    pause: () => whenReady.then(() => widget.pause()),
    setVolume: (v) => whenReady.then(() => widget.setVolume(v)),
    destroy: () => frame.remove(),
  };
};

// Makes the right player for a link. "on" holds the callbacks: play, pause, buffer, end, error.
export const createPlayer = (url, host, on) =>
  (providerOf(url) === "youtube" ? youtube : soundcloud)(url, host, on);
