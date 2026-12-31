import type { ClarificationQuestion, Priority } from "../contracts/generated";
import { questionList } from "../lib/exports";
import { PRIORITIES, type Requirement } from "../lib/requirements";
import { CopyButton } from "./CopyButton";

interface Props {
  questions: ClarificationQuestion[];
  requirements: readonly Requirement[];
  onOpenRequirement: (id: string) => void;
}

export function QuestionsView({ questions, requirements, onOpenRequirement }: Props) {
  if (!questions.length) {
    return (
      <p className="card empty">
        The analysis suggested no questions. Check the unclear and missing items yourself before
        relying on that.
      </p>
    );
  }
  const claimOf = (id: string) => requirements.find((r) => r.id === id)?.claim;
  const inPriority = (priority: Priority) => questions.filter((q) => q.priority === priority);
  const priorities = (Object.keys(PRIORITIES) as Priority[]).filter((p) => inPriority(p).length);

  return (
    <div className="with-rail">
      <aside className="rail" aria-label="About these questions">
        <p>Send these to the client to settle what is unclear or missing, most urgent first.</p>
        <div className="rail-actions">
          <CopyButton
            className="button primary"
            text={questionList(questions)}
            label="Copy all questions"
          />
        </div>
        <p className="hint">
          The copied list is plain text for the client, without item numbers or priorities.
        </p>
      </aside>
      <div className="questions">
        {priorities.map((priority) => {
          const { title, hint } = PRIORITIES[priority];
          return (
            <section key={priority} className="group" aria-labelledby={`priority-${priority}`}>
              <div className="group-header">
                <h3 id={`priority-${priority}`}>
                  {priority}: {title}
                </h3>
                <p className="hint">{hint}</p>
              </div>
              <ol className="card records">
                {inPriority(priority).map((question) => (
                  <li key={question.id} className="question">
                    <h4>{question.question}</h4>
                    <CopyButton
                      className="button quiet"
                      text={question.question}
                      label="Copy"
                      description={`Copy question: ${question.question}`}
                    />
                    <ul className="links" aria-label="Settles">
                      {question.requirement_ids.map((id) => (
                        <li key={id}>
                          <button type="button" onClick={() => onOpenRequirement(id)}>
                            <strong>{id}</strong> {claimOf(id)}
                          </button>
                        </li>
                      ))}
                    </ul>
                  </li>
                ))}
              </ol>
            </section>
          );
        })}
      </div>
    </div>
  );
}
