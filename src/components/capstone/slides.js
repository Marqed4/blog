// CISC 4900 PowerPoint page: loads the .pptx from /public and draws it in the browser with pptx-preview, plus a download button.
import { useEffect, useRef } from "react";
import { init } from "pptx-preview";
import Navbar from "../layout/navbar.js";
import Footer from "../layout/footer.jsx";
import "./slides.css";

// PUBLIC_URL keeps the path right even if the site is hosted in a subfolder
const PPTX_URL = `${process.env.PUBLIC_URL}/documents/popularvote-final-v3.pptx`;

const CISC4900PowerPoint = () => {
  // Points at the empty div the slides get drawn into (pptx-preview needs a real DOM node)
  const wrapperRef = useRef(null);

  // Runs once on load: creates the previewer and fetches the file
  useEffect(() => {
    document.title = "CISC 4900 - PopularVote PowerPoint";

    const node = wrapperRef.current;
    // Cancels the actual network request on cleanup, not just the draw. React's dev-mode
    // StrictMode runs this effect twice (mount, cleanup, mount again) to catch bugs like
    // this one: without a real abort, the first fetch still downloads the full 3.9MB file
    // for nothing before the second one starts.
    const controller = new AbortController();

    const previewer = init(node, {
      width: 960,
      height: 540,
      mode: "slide",
    });

    // Download the file as raw bytes, then hand them to the previewer
    fetch(PPTX_URL, { signal: controller.signal })
      .then((res) => res.arrayBuffer())
      .then((buffer) => previewer.preview(buffer))
      .catch((err) => {
        if (err.name !== "AbortError") throw err;
      });

    // Cleanup when leaving the page. Stop the download and any pending render. Empty the div to avoid duplicate slides.
    return () => {
      controller.abort();
      if (node) node.innerHTML = "";
    };
  }, []);

  // Layout: navbar, download button, then the empty div the slides render into
  return (
    <div className="cisc4900-ppt-container">
      <Navbar />
      <a className="ae-button ae-button--primary cisc4900-ppt-download" href={PPTX_URL} download>
        Download .pptx
      </a>

      <div className="cisc4900-ppt-viewer" ref={wrapperRef} />
      <Footer />
    </div>
  );
};

export default CISC4900PowerPoint;
