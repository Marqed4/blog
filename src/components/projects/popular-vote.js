// PopularVote project page: dead end. The original repo is retired in favour of CISC-4900-PopularVote.
import { useEffect } from "react";
import { Link } from "react-router-dom";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import "./popular-vote.css";

// Cartoon "road closed" barricade, inline SVG so there is no image asset to load
const ClosedSign = () => (
  <svg
    className="popular-vote-closed-sign"
    viewBox="0 0 320 260"
    role="img"
    aria-label="Cartoon road closed barricade sign"
  >
    {/* legs */}
    <rect x="50" y="150" width="16" height="100" rx="4" fill="#6b6b6b" stroke="#111" strokeWidth="5" />
    <rect x="254" y="150" width="16" height="100" rx="4" fill="#6b6b6b" stroke="#111" strokeWidth="5" />
    {/* ground */}
    <ellipse cx="160" cy="250" rx="130" ry="6" fill="#000" opacity="0.35" />
    {/* top board */}
    <rect x="20" y="30" width="280" height="70" rx="10" fill="#fff" stroke="#111" strokeWidth="6" />
    {/* hazard stripes, clipped to the board */}
    <clipPath id="pv-top"><rect x="20" y="30" width="280" height="70" rx="10" /></clipPath>
    <g clipPath="url(#pv-top)" fill="#f5a300">
      {[0, 1, 2, 3, 4, 5, 6, 7].map((i) => (
        <polygon key={i} points={`${20 + i * 40},100 ${50 + i * 40},30 ${70 + i * 40},30 ${40 + i * 40},100`} />
      ))}
    </g>
    <rect x="20" y="30" width="280" height="70" rx="10" fill="none" stroke="#111" strokeWidth="6" />
    {/* bottom board with text */}
    <rect x="20" y="110" width="280" height="70" rx="10" fill="#f5a300" stroke="#111" strokeWidth="6" />
    <text x="160" y="157" textAnchor="middle" fontSize="38" fontWeight="900" fill="#111" fontFamily="Arial Black, Arial, sans-serif">
      CLOSED
    </text>
    {/* warning lights */}
    <circle cx="58" cy="18" r="10" fill="#ff3b30" stroke="#111" strokeWidth="4" />
    <circle cx="262" cy="18" r="10" fill="#ff3b30" stroke="#111" strokeWidth="4" />
  </svg>
);

const PopularVote = () => {
  useEffect(() => {
    document.title = "PopularVote";
  }, []);

  return (
    <div className="popular-vote-container">
      <Navbar />

      <h1 className="workspace-page-title">
        <span className="workspace-page-title-text">PopularVote</span>
      </h1>

      <ClosedSign />

      <p className="popular-vote-description">This extension is deprecated.</p>
      <p className="popular-vote-description">
        See <Link to="/CISC-4900-PopularVote">CISC-4900-PopularVote</Link> for the maintained build.
      </p>

      <Footer />
    </div>
  );
};

export default PopularVote;
