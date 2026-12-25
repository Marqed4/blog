// Footer shown at the bottom of every page: my name and a link to my GitHub.
import { FaGithub } from "react-icons/fa";

export default function Footer() {
  return (
    <footer className="pv-footer">
      <span className="pv-footer-text">Marqed</span>
      <a
        className="pv-footer-link"
        href="https://github.com/Marqed4"
        target="_blank"
        rel="noopener noreferrer"
      >
        <FaGithub aria-hidden="true" />
        <span>GitHub</span>
      </a>
      {/* Map data credit for the 3D city: building footprints and borough outlines from NYC Open Data */}
      {/* Central Park trees and paths use OpenStreetMap data, which asks for this credit (ODbL) */}
      <span className="pv-footer-credit">
        Map data: NYC Open Data, modified. Central Park: ©{" "}
        <a href="https://www.openstreetmap.org/copyright" target="_blank" rel="noopener noreferrer">OpenStreetMap contributors</a>, ODbL.
      </span>
    </footer>
  );
}