// The deck strip under the cassette. It holds the knob and the key (passed as children)
// The rest of the strip is the row of keys (passed as a child too).
const Deck = ({ children }) => (
  <>
    <defs>
      <linearGradient id="ae-g-bevel-deck" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#fff" stopOpacity=".35" />
        <stop offset=".12" stopColor="#fff" stopOpacity="0" />
        <stop offset=".85" stopColor="#000" stopOpacity="0" />
        <stop offset="1" stopColor="#000" stopOpacity=".55" />
      </linearGradient>
      <linearGradient id="ae-g-deck" x1="0" y1="0" x2="0" y2="1">
        <stop offset="0" stopColor="#3a3a45" />
        <stop offset="1" stopColor="#1b1b22" />
      </linearGradient>
    </defs>
    <rect x="6" y="134" width="252" height="52" rx="10" fill="url(#ae-g-deck)" stroke="#0a0a0d" />
    <rect x="6" y="134" width="252" height="52" rx="10" fill="url(#ae-g-bevel-deck)" opacity=".7" />
    {children}
  </>
);

export default Deck;
