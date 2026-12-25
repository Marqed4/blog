// Short list of high-energy tracks for the home page preview (press Space).
// Picked from tracks.json by title; each entry is matched back to the tape by URL.
// Edit freely: add or remove URLs, they only need to exist in tracks.json.
const ENERGETIC = [
  "https://www.youtube.com/watch?v=7A56EKMhqQc", // Alan Fitzpatrick - We Do What We Want
  "https://www.youtube.com/watch?v=gEABPD4wNCg", // Madeon - The City
  "https://www.youtube.com/watch?v=fUzp-fP1gRE", // Marvellous Cain, Cutty Ranks and Dreamteam - The HitMan (Dreamteam Remix)
  "https://www.youtube.com/watch?v=OGvczoCWh60", // Snow Strippers - Under Your Spell
  "https://www.youtube.com/watch?v=Xk_nISAyA94", // Nero - Innocence
  "https://www.youtube.com/watch?v=O6LhZwTSmRo", // Zeds Dead X Flux Pavilion X DeathbyRomy - Waves
  "https://www.youtube.com/watch?v=kYHoSET3SGU", // Swedish House Mafia and Connie Constance - Heaven Takes You Home
  "https://www.youtube.com/watch?v=hvOUh9Q-G-8", // Crystal Castles - it fit when i was a kid
  "https://www.youtube.com/watch?v=7exVPb0_KL8", // Fred again..- Delilah (pull me out of this)
  "https://www.youtube.com/watch?v=o04VUeeJjWk", // Jack Villa, Rezone - Rapture
];

// Pick one at random, skipping the track that just played if possible
export function randomEnergetic(lastUrl) {
  const pool = ENERGETIC.filter((u) => u !== lastUrl);
  const list = pool.length ? pool : ENERGETIC;
  return list[Math.floor(Math.random() * list.length)];
}

export default ENERGETIC;
