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
      <p className="empty">
        The analysis suggested no questions. Check the unclear and missing items yourself before
        relying on that.
      </p>
    );
  }
  const claimOf = (id: string) => requirements.find((r) => r.id === id)?.claim;

  return (
    <div className="narrow">
      <div className="view-header">
        <p>Send these to the client to settle what is unclear or missing, most urgent first.</p>
        <CopyButton text={questionList(questions)} label="Copy all questions" />
      </div>
      {(Object.keys(PRIORITIES) as Priority[]).map((priority) => {
        const group = questions.filter((q) => q.priority === priority);
        if (!group.length) return null;
        const { title, hint } = PRIORITIES[priority];
        return (
          <section key={priority} className="group" aria-labelledby={`priority-${priority}`}>
            <h3 id={`priority-${priority}`}>
              {priority}: {title}
            </h3>
            <p className="hint">{hint}</p>
            <ol className="plain">
              {group.map((question) => (
                <li key={question.id} className="card question">
                  <h4>{question.question}</h4>
                  <ul className="links">
                    {question.requirement_ids.map((id) => (
                      <li key={id}>
                        <button type="button" onClick={() => onOpenRequirement(id)}>
                          <strong>{id}</strong> {claimOf(id)}
                        </button>
                      </li>
                    ))}
                  </ul>
                  <CopyButton
                    className="button quiet"
                    text={question.question}
                    label="Copy"
                    description={`Copy question: ${question.question}`}
                  />
                </li>
              ))}
            </ol>
          </section>
        );
      })}
    </div>
  );
}
