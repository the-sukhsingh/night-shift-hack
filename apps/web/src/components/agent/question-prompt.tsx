import type { AgentQuestion, AgentQuestionAnswers, AgentQuestionRequest } from "@nightshift/protocol";
import { Message as MessageIcon, Tick as TickIcon } from "@/components/icons/huge";
import * as React from "react";
import { Button } from "@/components/ui/button";
import { Input } from "@/components/ui/input";
import { Textarea } from "@/components/ui/textarea";
import { cn } from "@/lib/utils";

/** What the user has picked or typed for one question. */
interface Draft {
  picked: string[];
  other: string;
}

function initialDrafts(questions: AgentQuestion[]): Record<string, Draft> {
  const drafts: Record<string, Draft> = {};
  for (const q of questions) {
    const wanted = q.defaultValue ?? [];
    if (q.type === "text") drafts[q.id] = { picked: [], other: wanted[0] ?? "" };
    else if (q.type === "multi") drafts[q.id] = { picked: wanted.filter((v) => q.options.some((o) => o.value === v)), other: "" };
    else {
      const first = wanted.find((v) => q.options.some((o) => o.value === v));
      drafts[q.id] = { picked: first ? [first] : [], other: "" };
    }
  }
  return drafts;
}

function answerOf(q: AgentQuestion, d: Draft): string[] {
  const other = d.other.trim();
  if (q.type === "text") return other ? [other] : [];
  return other ? [...d.picked, other] : d.picked;
}

/**
 * Questions the agent asked through its ask_user tool: single and multiple choice, free text and yes/no.
 * The agent waits until the user submits or dismisses.
 */
export function QuestionPrompt({
  request,
  onSubmit,
  onDismiss,
}: {
  request: AgentQuestionRequest;
  onSubmit: (answers: AgentQuestionAnswers) => void;
  onDismiss: () => void;
}) {
  const [drafts, setDrafts] = React.useState(() => initialDrafts(request.questions));
  const [busy, setBusy] = React.useState(false);

  const patch = (id: string, next: Partial<Draft>) =>
    setDrafts((d) => ({ ...d, [id]: { ...d[id]!, ...next } }));

  const complete = request.questions.every((q) => !q.required || answerOf(q, drafts[q.id]!).length > 0);

  const submit = () => {
    if (!complete || busy) return;
    setBusy(true);
    const answers: AgentQuestionAnswers = {};
    for (const q of request.questions) answers[q.id] = answerOf(q, drafts[q.id]!);
    onSubmit(answers);
  };

  return (
    <section
      aria-label="Question from the agent"
      className="flex w-full flex-col gap-4 rounded-2xl border border-border/60 bg-background p-4 text-sm"
    >
      <header className="flex items-center gap-3">
        <span
          aria-hidden="true"
          className="grid size-8 shrink-0 place-items-center rounded-full border border-border/60 text-muted-foreground"
        >
          <MessageIcon className="size-4" />
        </span>
        <div className="min-w-0 flex-1">
          <div className="font-medium text-foreground">{request.title ?? "The agent has a question"}</div>
          <div className="text-xs text-muted-foreground">It is waiting for your answer.</div>
        </div>
      </header>

      {request.questions.map((q) => (
        <QuestionField key={q.id} question={q} draft={drafts[q.id]!} onChange={(next) => patch(q.id, next)} />
      ))}

      <footer className="flex flex-wrap items-center gap-2">
        <Button variant="default" size="sm" disabled={!complete || busy} onClick={submit}>
          Send answers
        </Button>
        <Button variant="ghost" size="sm" disabled={busy} onClick={onDismiss}>
          Skip
        </Button>
      </footer>
    </section>
  );
}

function QuestionField({
  question: q,
  draft,
  onChange,
}: {
  question: AgentQuestion;
  draft: Draft;
  onChange: (next: Partial<Draft>) => void;
}) {
  const labelId = React.useId();
  const multi = q.type === "multi";

  const toggle = (value: string) => {
    if (multi) {
      onChange({
        picked: draft.picked.includes(value) ? draft.picked.filter((v) => v !== value) : [...draft.picked, value],
      });
    } else {
      // Choosing an option replaces anything typed into the "other" box.
      onChange({ picked: [value], other: "" });
    }
  };

  return (
    <div className="flex flex-col gap-2">
      <div id={labelId} className="flex flex-col gap-0.5">
        {q.header && <span className="text-xs font-medium text-muted-foreground">{q.header}</span>}
        <span className="font-medium text-foreground">
          {q.prompt}
          {!q.required && <span className="ml-1.5 text-xs font-normal text-muted-foreground">Optional</span>}
        </span>
      </div>

      {q.type === "text" ? (
        <Textarea
          aria-labelledby={labelId}
          rows={2}
          value={draft.other}
          placeholder={q.placeholder ?? "Type your answer"}
          onChange={(e) => onChange({ other: e.target.value })}
        />
      ) : q.type === "confirm" ? (
        <div role="radiogroup" aria-labelledby={labelId} className="flex gap-2">
          {q.options.map((o) => {
            const on = draft.picked.includes(o.value);
            return (
              <Button
                key={o.value}
                role="radio"
                aria-checked={on}
                variant={on ? "default" : "secondary"}
                size="sm"
                onClick={() => toggle(o.value)}
              >
                {o.label}
              </Button>
            );
          })}
        </div>
      ) : (
        <div role={multi ? "group" : "radiogroup"} aria-labelledby={labelId} className="flex flex-col gap-1.5">
          {q.options.map((o) => {
            const on = draft.picked.includes(o.value);
            return (
              <button
                key={o.value}
                type="button"
                role={multi ? "checkbox" : "radio"}
                aria-checked={on}
                onClick={() => toggle(o.value)}
                className={cn(
                  "flex w-full cursor-pointer items-start gap-2.5 rounded-lg px-3 py-2 text-left shadow-xs ring-1 transition-[background-color,box-shadow] outline-none focus-visible:ring-2 focus-visible:ring-primary",
                  on ? "bg-primary/10 ring-primary" : "bg-control ring-line hover:bg-muted",
                )}
              >
                <span
                  aria-hidden="true"
                  className={cn(
                    "mt-0.5 grid size-4 shrink-0 place-items-center ring-1 transition-colors",
                    multi ? "rounded-sm" : "rounded-full",
                    on ? "bg-primary text-white ring-primary" : "ring-line",
                  )}
                >
                  {on && <TickIcon className="size-3" />}
                </span>
                <span className="flex min-w-0 flex-col">
                  <span className="text-foreground">{o.label}</span>
                  {o.description && <span className="text-xs text-muted-foreground">{o.description}</span>}
                </span>
              </button>
            );
          })}
          {q.allowOther && (
            <Input
              aria-label={`Other answer for: ${q.prompt}`}
              value={draft.other}
              placeholder={q.placeholder ?? "Something else..."}
              onChange={(e) => onChange(multi ? { other: e.target.value } : { other: e.target.value, picked: [] })}
            />
          )}
        </div>
      )}
    </div>
  );
}
