// Decisions list: each item is a question, the answer I chose, and a short explanation.
// Data-driven: add a record to decisions.js and it appears here.
import "./decision-tree.css";

const DecisionTree = ({ decisions }) => (
  <section className="decision-tree" aria-label="Decisions I made">
    <h2 className="section-heading">Decisions</h2>
    <ol className="decision-tree-list">
      {decisions.map(({ id, question, answer, why }) => (
        <li key={id} className="decision-node">
          <h3 className="decision-question">{question}</h3>
          <p><strong>{answer}</strong></p>
          <p>{why}</p>
        </li>
      ))}
    </ol>
  </section>
);

export default DecisionTree;
