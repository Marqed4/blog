// Resume page (route /Resume): a download button and the PDF shown in an iframe.
// Phones show a picture of the resume instead: their browsers draw a PDF in an iframe as one
// tiny page in a big empty box. Tapping the picture opens the real PDF.
import { useEffect, useState } from "react";
import Footer from "../layout/footer.jsx";
import Navbar from "../layout/navbar.js";
import { isSmallScreen } from "../layout/settings.js";

// PUBLIC_URL keeps the path right if the site is hosted in a subfolder
const RESUME_URL = `${process.env.PUBLIC_URL}/documents/zacheryfrancis-resume-12-22-2026.pdf`;
// The same page as a picture (made from the PDF), for phones
const RESUME_IMAGE = `${process.env.PUBLIC_URL}/documents/zacheryfrancis-resume-12-22-2026.png`;

const Resume = () => {
  const [small] = useState(isSmallScreen);
  // Sets the browser tab title when the page loads
  useEffect(() => {
    document.title = "Zachery Francis - Resume";
  }, []);

  // #toolbar=0&navpanes=0 on the iframe asks the browser's PDF viewer to hide its toolbar and side panel, and view=FitH to fit the page to the frame width.
  return (
    <div className="resume-container">
      <Navbar />

      <a className="ae-button ae-button--primary resume-download" href={RESUME_URL} download>
        Download .pdf
      </a>

      {small ? (
        <a className="resume-image-link" href={RESUME_URL}>
          <img className="resume-image" src={RESUME_IMAGE} alt="Zachery Francis resume (tap to open the PDF)" />
        </a>
      ) : (
        <iframe
          className="resume-pdf-viewer"
          src={`${RESUME_URL}#toolbar=0&navpanes=0&view=FitH`}
          title="Zachery Francis Resume"
        />
      )}
      <Footer />
    </div>
  );
};

export default Resume;
