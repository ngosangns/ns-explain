// The quiz: one choice per question, right or wrong at once, and a score. Both language tabs repeat the
// questions, so an answer is kept by the question's position and drawn in both.

export function mountQuiz(): void {
  const questions = [...document.querySelectorAll<HTMLElement>("[data-nsx-q]")];
  if (!questions.length) return;
  const answers = new Map<string, string>();
  const total = new Set(questions.map((q) => q.dataset.nsxQ!)).size;

  const draw = (): void => {
    let right = 0;
    for (const [question, choice] of answers) {
      const picked = questions.find((q) => q.dataset.nsxQ === question)?.querySelector(`[data-nsx-choice="${choice}"]`);
      if (picked?.hasAttribute("data-nsx-right")) right++;
    }
    for (const question of questions) {
      const choice = answers.get(question.dataset.nsxQ!);
      delete question.dataset.nsxResult;
      for (const button of question.querySelectorAll<HTMLButtonElement>("[data-nsx-choice]")) {
        const picked = button.dataset.nsxChoice === choice;
        if (choice == null) {
          button.removeAttribute("aria-disabled");
          button.removeAttribute("aria-pressed");
          continue;
        }
        button.setAttribute("aria-disabled", "true");
        button.setAttribute("aria-pressed", String(picked));
        if (picked) question.dataset.nsxResult = button.hasAttribute("data-nsx-right") ? "right" : "wrong";
      }
    }
    for (const score of document.querySelectorAll<HTMLElement>("[data-nsx-score]")) {
      score.textContent = (score.dataset.nsxScore ?? "")
        .replace("{right}", String(right)).replace("{done}", String(answers.size)).replace("{total}", String(total));
      score.hidden = !answers.size;
    }
    for (const reset of document.querySelectorAll<HTMLElement>("[data-nsx-quiz-reset]")) reset.hidden = !answers.size;
  };

  document.addEventListener("click", (event) => {
    const target = event.target;
    if (!(target instanceof Element)) return;
    if (target.closest("[data-nsx-quiz-reset]")) {
      answers.clear();
      draw();
      return;
    }
    const button = target.closest<HTMLElement>("[data-nsx-choice]");
    const question = button?.closest<HTMLElement>("[data-nsx-q]");
    if (!button || !question || answers.has(question.dataset.nsxQ!)) return;
    answers.set(question.dataset.nsxQ!, button.dataset.nsxChoice!);
    draw();
  });
}
