// The "How to review" guide on a reviewer page. The renderer writes it, so a manifest has nothing to fill. It
// names only the sections that the page has, and the comment buttons by their real labels.

import { escHtml } from "../../core/html.ts";
import { SHARED_COPY } from "../../core/l10n.ts";
import type { Lang } from "../../core/template.ts";
import { sectionCard } from "../../core/ui.ts";

export interface PageSection { id: string; title: string }

type Link = (id: string) => string;

interface Guide {
  title: string;
  first: string; firstHead: string;
  checkHead: string;
  checks: Record<"behavior" | "endToEndFlows" | "codeChanges" | "evidence" | "review" | "edits" | "testResults", (link: string) => string>;
  noTests: string;
  commentHead: string;
  comment: (c: Record<string, string>) => string[];
  approveHead: string;
  approve: string[];
}

const GUIDE: Record<Lang, Guide> = {
  vi: {
    title: "Cách review",
    firstHead: "Đọc trước",
    first: "Đọc các phần này theo thứ tự để biết việc gì sai và đã sửa ra sao:",
    checkHead: "Kiểm tra",
    checks: {
      behavior: (l) => `${l}: từng trường hợp có đúng như bạn mong không? Có thiếu lúc lỗi hoặc lúc hiếm gặp không?`,
      endToEndFlows: (l) => `${l}: đi theo từng bước như một người dùng. Bước nào khó hiểu, thiếu, hoặc sai?`,
      codeChanges: (l) => `${l}: mã có làm đúng như lời giải thích không? Có thay đổi nào ngoài việc cần sửa không? Nếu bạn không đọc mã, hãy nhờ người đọc mã xem phần này.`,
      evidence: (l) => `${l}: có thật sự cho thấy điều trang này nói không?`,
      review: (l) => `${l}: lỗi nào còn chưa sửa, việc nào phải làm trước khi gộp?`,
      edits: (l) => `${l}: câu mới có giữ đúng nghĩa và dễ hiểu hơn câu cũ không?`,
      testResults: (l) => `${l}: đã chạy chưa, có đạt hết không, chạy rộng tới đâu?`,
    },
    noTests: "Trang này không có kết quả test. Hãy hỏi người làm đã kiểm tra bằng cách nào.",
    commentHead: "Bình luận và gửi lại",
    comment: (c) => [
      `Trên máy tính, rê chuột vào một đoạn hoặc bôi đen chữ; trên điện thoại, chạm vào đoạn đó. Bấm nút ${c.comment}, viết, rồi bấm ${c.save}.`,
      `Xong thì bấm “${c.send}”. Nếu không thấy nút đó, bấm “${c.copy}” rồi dán cho người đã gửi trang này.`,
    ],
    approveHead: "Khi nào đồng ý",
    approve: [
      "Đồng ý khi việc trang này nói đúng là việc cần làm, các trường hợp đều đúng, test đạt (hoặc bạn chấp nhận lý do chưa chạy), và không còn lỗi hay câu hỏi nào chưa trả lời.",
      "Để đồng ý, bình luận “Đồng ý” vào tiêu đề trang rồi gửi. Chưa đồng ý thì nói rõ cần sửa gì.",
    ],
  },
  en: {
    title: "How to review",
    firstHead: "Read first",
    first: "Read these in order to learn what was wrong and how it was fixed:",
    checkHead: "Check",
    checks: {
      behavior: (l) => `${l}: is each case what you expect? Is a failure or a rare case missing?`,
      endToEndFlows: (l) => `${l}: follow the steps as a user would. Is a step unclear, missing, or wrong?`,
      codeChanges: (l) => `${l}: does the code do what the explanation says? Is there a change beyond the fix? If you do not read code, ask someone who does to check this part.`,
      evidence: (l) => `${l}: does it really show what this page claims?`,
      review: (l) => `${l}: which fault is still open, and what must happen before merge?`,
      edits: (l) => `${l}: does each new wording keep the meaning and read better than the old one?`,
      testResults: (l) => `${l}: were the tests run, did all pass, and how much did they cover?`,
    },
    noTests: "This page has no test results. Ask the author how the change was checked.",
    commentHead: "Comment and send back",
    comment: (c) => [
      `On a computer, point at a block or select text; on a phone, tap the block. Press the ${c.comment} button, write, then press ${c.save}.`,
      `When you finish, press “${c.send}”. If you do not see that button, press “${c.copy}” and paste the result to the person who sent you this page.`,
    ],
    approveHead: "When to approve",
    approve: [
      "Approve when the page describes the right job, every case is right, the tests pass (or you accept why they were not run), and no fault or question is still open.",
      "To approve, comment “Approve” on the page title and send it. If you do not approve, say what must change.",
    ],
  },
};

const FIRST = ["background", "problem", "fix", "plainTerms"];
const CHECKS = ["behavior", "endToEndFlows", "codeChanges", "review", "edits", "evidence", "testResults"] as const;

/** `sections` are the other sections of this page, in page order. `testsExpected`: this case can show test results. */
export function renderHowToReview(sections: PageSection[], lang: Lang, testsExpected: boolean): string {
  const g = GUIDE[lang];
  const titles = new Map(sections.map((s) => [s.id.replace(/^sec-/, ""), s.title]));
  const link: Link = (id) => `<a class="link underline underline-offset-2" href="#sec-${id}">${escHtml(titles.get(id)!)}</a>`;
  const list = (items: string[], tag = "ul", cls = "list-disc") =>
    items.length ? `<${tag} class="${cls} flex flex-col gap-1 ps-5 text-sm">${items.map((i) => `<li>${i}</li>`).join("")}</${tag}>` : "";
  const part = (head: string, body: string) => (body ? `<h3 class="text-base font-semibold">${head}</h3>${body}` : "");

  const first = FIRST.filter((id) => titles.has(id)).map(link);
  const checks = CHECKS.filter((id) => titles.has(id)).map((id) => g.checks[id](link(id)));
  if (testsExpected && !titles.has("testResults")) checks.push(g.noTests);
  const comments = SHARED_COPY[lang].comments;

  return sectionCard(
    "howToReview",
    escHtml(g.title),
    [
      part(g.firstHead, first.length ? `<p class="text-sm">${g.first}</p>${list(first, "ol", "list-decimal")}` : ""),
      part(g.checkHead, list(checks)),
      part(g.commentHead, list(g.comment(comments).map(escHtml))),
      part(g.approveHead, list(g.approve)),
    ].join(""),
  );
}

export function howToTitle(lang: Lang): string {
  return GUIDE[lang].title;
}
