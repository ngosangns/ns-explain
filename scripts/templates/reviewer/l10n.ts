// Copy for the reviewer template. Vietnamese is the default.

import type { Lang } from "../../core/template.ts";

export interface TestCopy {
  title: string; notRun: string; passed: string; skipped: string;
  scope: string; scopes: Record<string, string>; command: string;
  failedHead: string; failedNone: string; earlier: string; cause: string;
  changesHead: string; specDesc: string; kinds: Record<string, string>;
}
export interface PlanCopy {
  title: string; fileDesc: string; touched: (n: number, m: number) => string;
  status: Record<string, string>; states: Record<string, string>;
}
export interface ReviewCopy {
  title: string; findings: string; noFindings: string; claims: string; beforeMerge: string;
  read: string; readKinds: Record<"full" | "partly" | "notRead", string>;
  severities: Record<string, string>; statuses: Record<string, string>; holds: Record<string, string>;
  scenario: string; evidence: string; fix: string; proof: string; findingDesc: string; claimDesc: string;
}
export interface EndToEndCopy {
  title: string;
  changed: string;
  before: string;
  detail: string;
  terms: string;
  untraced: string;
  branches: Record<"main" | "error" | "wait" | "retry", string>;
}
export interface ProblemCopy {
  title: string;
  what: string;
  who: string;
  when: string;
  cause: string;
  causeUnknown: string;
  causeUnknownTag: string;
}
export interface FixCopy {
  title: string;
  what: string;
  why: string;
}
export interface CodeChangesCopy {
  title: string;
  fileWhat: string;
  fileWhy: string;
  fileRole: string;
  hunkExplain: string;
}
export interface EvidenceCopy {
  title: string;
  supports: string;
  source: string;
  when: string;
  stage: string;
  before: string;
  after: string;
  none: string;
  leftOut: string;
  redacted: string;
  truncated: string;
  local: string;
  remote: string;
  open: string;
  supportProblem: string;
  supportFix: string;
  supportStep: (flow: number, flowTitle: string, step: number) => string;
  supportHunk: (path: string, line?: number) => string;
  kinds: Record<"screenshot" | "video" | "log" | "console" | "file", string>;
  size: (bytes: number) => string;
}
export interface BackgroundCopy {
  title: string;
  product: string;
  users: string;
  area: string;
  problem: string;
  terms: string;
}
export interface RemoteCopy {
  title: string;
  noRemote: string;
  unknownRemote: (name: string) => string;
  unknownHost: (host: string, project: string) => string;
  request: (kind: "pr" | "mr", n: number) => string;
  branch: (name: string) => string;
  branchLocal: (name: string) => string;
  branchNotRemote: (name: string) => string;
  compare: (base: string, head: string) => string;
  baseCommit: (sha: string) => string;
  headCommit: (sha: string) => string;
  notOnRemote: (label: string) => string;
}
export interface BehaviorCopy {
  title: string;
  trigger: string;
  before: string;
  after: string;
  noBefore: string;
  noAfter: string;
  unknownBefore: string;
  unknownAfter: string;
  evidence: string;
  untraced: string;
  kinds: Record<"main" | "error" | "edge" | "wait" | "retry", string>;
}
export interface ComponentsCopy {
  title: string;
  what: string;
  receives: string;
  handsOn: string;
  talksTo: string;
  none: string;
  appearsIn: string;
  onStep: string;
  step: string;
  external: string;
}
export interface CoverageCopy {
  title: string;
  summary: (main: number, hunks: number, excluded: number) => string;
  mainTitle: string;
  excludedTitle: string;
  note: string;
  statuses: Record<"added" | "modified" | "deleted" | "renamed", string>;
  reasons: Record<"generated" | "lockfile" | "vendored" | "build" | "snapshot" | "binary" | "test" | "formal", string>;
}
export interface Copy {
  /** Header line. The arguments are HTML. */
  target: (to: string | null, from: string, ref: string) => string;
  codeHint: string;
  background: BackgroundCopy;
  evidence: EvidenceCopy;
  problem: ProblemCopy;
  fix: FixCopy;
  views: { user: string; technical: string };
  codeChanges: CodeChangesCopy;
  remote: RemoteCopy;
  skipped: string;
  plan: PlanCopy;
  review: ReviewCopy;
  features: string;
  plain: string;
  behavior: BehaviorCopy;
  endToEnd: EndToEndCopy;
  components: ComponentsCopy;
  coverage: CoverageCopy;
  codeReaders: string;
  lenses: Record<"creational" | "structural" | "behavioral", string>;
  edits: string;
  diagram: string;
  flows: string;
  groups: Record<string, string>;
  tests: TestCopy;
}

export const L10N: Record<Lang, Copy> = {
  vi: {
    target: (to, from, ref) => `${to ? `Giải thích mã ở bản lưu ${to}` : "Giải thích mã đang sửa, chưa lưu"}${ref ? ` (nhánh ${ref})` : ""}, so với bản lưu ${from}.`,
    codeHint: "Mã thật của chương trình. Lời giải thích phía trên nói đoạn này làm gì bằng lời thường.",
    problem: {
      title: "Vấn đề",
      what: "Chuyện gì sai hoặc thiếu",
      who: "Ai gặp phải",
      when: "Khi nào",
      cause: "Nguyên nhân",
      causeUnknown: "Không xác định được nguyên nhân từ mã, commit message hay issue.",
      causeUnknownTag: "Chưa xác định được nguyên nhân",
    },
    views: { user: "Góc nhìn người dùng", technical: "Góc nhìn kỹ thuật" },
    fix: {
      title: "Cách sửa",
      what: "Đã làm gì",
      why: "Vì sao làm cách này",
    },
    evidence: {
      title: "Bằng chứng",
      supports: "Hỗ trợ",
      source: "Nguồn",
      when: "Khi nào",
      stage: "Giai đoạn",
      before: "Trước",
      after: "Sau",
      none: "Không tìm thấy hoặc không tạo được bằng chứng nào cho thay đổi này.",
      leftOut: "Không đưa vào được",
      redacted: "Đã che thông tin nhạy cảm",
      truncated: "Đã cắt bớt vì quá dài",
      local: "Bản sao cạnh trang",
      remote: "Liên kết công khai",
      open: "Mở",
      supportProblem: "Vấn đề",
      supportFix: "Cách sửa",
      supportStep: (flow, flowTitle, step) => `Luồng ${flow + 1} “${flowTitle}” › bước ${step + 1}`,
      supportHunk: (path, line) => `Đoạn mã ${path}${line != null ? `:${line}` : ""}`,
      kinds: {
        screenshot: "Ảnh chụp màn hình",
        video: "Video",
        log: "Log",
        console: "Kết quả console",
        file: "Tệp",
      },
      size: (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`,
    },
    codeChanges: {
      title: "Thay đổi mã trong các file chính",
      fileRole: "File này để làm gì",
      fileWhat: "Thay đổi gì",
      fileWhy: "Vì sao",
      hunkExplain: "Giải thích",
    },
    background: {
      title: "Bối cảnh",
      product: "Sản phẩm này là gì",
      users: "Ai dùng nó",
      area: "Phần thay đổi này nói về gì",
      problem: "Trước đây có gì chưa ổn",
      terms: "Vài từ cần biết",
    },
    remote: {
      title: "Remote",
      noRemote: "Bản mã này chưa nối với bản trên mạng.",
      unknownRemote: (name) => `Bản trên mạng ${name} không rõ là GitHub hay GitLab — không có link.`,
      unknownHost: (host, project) => `Bản trên mạng ở ${host}/${project} không rõ là GitHub hay GitLab — không có link.`,
      request: (kind, n) => (kind === "mr" ? `MR !${n}` : `PR #${n}`),
      branch: (name) => `Nhánh ${name}`,
      branchLocal: (name) => `Nhánh ${name} — chỉ có ở máy này, chưa có trên remote`,
      branchNotRemote: (name) => `Nhánh ${name} — không có trên remote`,
      compare: (base, head) => `So sánh ${base}...${head}`,
      baseCommit: (sha) => `Commit gốc ${sha}`,
      headCommit: (sha) => `Commit ${sha}`,
      notOnRemote: (label) => `${label} — chưa đẩy lên remote`,
    },
    skipped: "File đã đổi nhưng không giải thích",
    plan: {
      title: "Kế hoạch liên quan", fileDesc: "Kế hoạch mà change này thực hiện.",
      touched: (n, m) => `${n} / ${m} bước của kế hoạch chạm tới change này`,
      status: { draft: "Bản nháp", approved: "Đã duyệt", "in-progress": "Đang làm", done: "Xong" },
      states: { todo: "Chưa làm", doing: "Đang làm", done: "Xong", blocked: "Bị chặn" },
    },
    review: {
      title: "Kết quả review", findings: "Lỗi tìm thấy", noFindings: "Không tìm thấy lỗi.",
      claims: "Lời hứa trong mô tả", beforeMerge: "Việc cần làm trước khi merge", read: "Phạm vi đã đọc",
      readKinds: { full: "Đọc hết", partly: "Đọc một phần", notRead: "Chưa đọc" },
      severities: { high: "Nặng", medium: "Vừa", low: "Nhẹ" },
      statuses: { proven: "Đã chứng minh", suspected: "Nghi ngờ" },
      holds: { yes: "Đúng", no: "Sai", unproven: "Chưa chứng minh" },
      scenario: "Tình huống", evidence: "Đã kiểm tra", fix: "Cách sửa", proof: "Bằng chứng",
      findingDesc: "Chỗ có lỗi này.", claimDesc: "Chỗ dùng để kiểm tra lời hứa này.",
    },
    features: "Tính năng bị ảnh hưởng", plain: "Nói cho dễ hiểu",
    behavior: {
      title: "Hành vi trước và sau",
      trigger: "Khi", before: "Trước", after: "Sau",
      noBefore: "Trước đây không có hành vi này — đây là tính năng mới.",
      noAfter: "Hành vi này không còn nữa.",
      unknownBefore: "Không xác định được hành vi trước từ mã gốc.",
      unknownAfter: "Không xác định được hành vi sau.",
      evidence: "Bằng chứng", untraced: "Chưa xác định được",
      kinds: { main: "Luồng chính", error: "Lỗi", edge: "Trường hợp biên", wait: "Đang chờ", retry: "Thử lại" },
    },
    endToEnd: {
      title: "Luồng từ đầu đến cuối",
      changed: "Thay đổi", before: "Trước:", detail: "Chi tiết kỹ thuật",
      terms: "Từ ngữ kỹ thuật", untraced: "Chưa lần theo",
      branches: { main: "Luồng chính", error: "Lỗi", wait: "Đang chờ", retry: "Thử lại" },
    },
    components: {
      title: "Các thành phần",
      what: "Là gì và làm gì", receives: "Nhận vào", handsOn: "Chuyển tiếp",
      talksTo: "Nói chuyện với", none: "Không có thành phần khác",
      appearsIn: "Xuất hiện ở", onStep: "Thành phần", step: "bước",
      external: "Bên ngoài hệ thống",
    },
    coverage: {
      title: "File thay đổi và độ phủ",
      summary: (main, hunks, excluded) => `${main} tệp nguồn chính được phủ (${hunks} đoạn thay đổi); ${excluded} tệp đã loại trừ khỏi kiểm tra phủ.`,
      mainTitle: "Nguồn chính đã phủ", excludedTitle: "Đã loại trừ khỏi kiểm tra phủ",
      note: "Cấu hình được tính là nguồn chính; test, đặc tả hình thức và các loại file nêu trên được bỏ qua.",
      statuses: { added: "Mới", modified: "Sửa", deleted: "Xóa", renamed: "Đổi tên" },
      reasons: {
        generated: "Sinh tự động (generated)", lockfile: "File khóa (lockfile)",
        vendored: "Thư viện bên thứ ba (vendored)", build: "Kết quả build (build output)",
        snapshot: "Ảnh chụp test (snapshot)", binary: "Tệp nhị phân (binary)",
        test: "File test", formal: "Đặc tả hình thức hoặc chứng minh (formal)",
      },
    },
    codeReaders: "Phần cho người đọc code",
    lenses: { creational: "Khởi tạo", structural: "Cấu trúc", behavioral: "Hành vi" },
    edits: "Sửa câu chữ",
    tests: {
      title: "Kết quả test", notRun: "Chưa chạy test", passed: "đạt", skipped: "bỏ qua",
      scope: "Phạm vi", scopes: { full: "Toàn bộ repo", package: "Cả package", related: "Chỉ spec liên quan" },
      command: "Lệnh chạy", failedHead: "Test lỗi", failedNone: "Không có test nào lỗi.",
      earlier: "Lần chạy trước đó", cause: "Nguyên nhân",
      changesHead: "Test thêm hoặc sửa trong change này",
      specDesc: "File spec có test thêm hoặc sửa trong change này.",
      kinds: { added: "Thêm", modified: "Sửa" },
    },
    diagram: "Sơ đồ", flows: "Luồng chạy",
    groups: { added: "Thêm", modified: "Sửa", removed: "Xóa" },
  },
  en: {
    target: (to, from, ref) => `${to ? `Explains the code at commit ${to}` : "Explains uncommitted code"}${ref ? ` (${ref})` : ""}, compared with ${from}.`,
    codeHint: "Real code. The explanation above says in plain words what this does.",
    problem: {
      title: "Problem",
      what: "What was wrong or missing",
      who: "Who saw it",
      when: "When it happened",
      cause: "Cause",
      causeUnknown: "The cause could not be established from the code, commit message, or issue.",
      causeUnknownTag: "Cause not established",
    },
    views: { user: "User view", technical: "Technical view" },
    fix: {
      title: "Fix",
      what: "What was done",
      why: "Why this way",
    },
    evidence: {
      title: "Evidence",
      supports: "Supports",
      source: "Source",
      when: "When",
      stage: "Stage",
      before: "Before",
      after: "After",
      none: "No evidence was found or produced for this change.",
      leftOut: "Left out",
      redacted: "Sensitive details removed",
      truncated: "Truncated to the size cap",
      local: "Local copy beside the page",
      remote: "Public link",
      open: "Open",
      supportProblem: "Problem",
      supportFix: "Fix",
      supportStep: (flow, flowTitle, step) => `Flow ${flow + 1} “${flowTitle}” › step ${step + 1}`,
      supportHunk: (path, line) => `Hunk ${path}${line != null ? `:${line}` : ""}`,
      kinds: {
        screenshot: "Screenshot",
        video: "Video",
        log: "Log",
        console: "Console output",
        file: "File",
      },
      size: (bytes) => `${Math.max(1, Math.round(bytes / 1024))} KB`,
    },
    codeChanges: {
      title: "Code changes in main source files",
      fileRole: "What this file is for",
      fileWhat: "What changed",
      fileWhy: "Why",
      hunkExplain: "Explanation",
    },
    background: {
      title: "Background",
      product: "What the product is",
      users: "Who uses it",
      area: "The part this change is about",
      problem: "What was wrong or missing",
      terms: "A few terms to know",
    },
    remote: {
      title: "Remote",
      noRemote: "No remote is configured for this repository.",
      unknownRemote: (name) => `Remote ${name} is not a GitHub or GitLab host — link omitted.`,
      unknownHost: (host, project) => `Remote ${host}/${project} is not a known GitHub or GitLab host — link omitted.`,
      request: (kind, n) => (kind === "mr" ? `MR !${n}` : `PR #${n}`),
      branch: (name) => `Branch ${name}`,
      branchLocal: (name) => `Branch ${name} — local only, not on the remote`,
      branchNotRemote: (name) => `Branch ${name} — not on the remote`,
      compare: (base, head) => `Compare ${base}...${head}`,
      baseCommit: (sha) => `Base commit ${sha}`,
      headCommit: (sha) => `Commit ${sha}`,
      notOnRemote: (label) => `${label} — not on the remote`,
    },
    skipped: "Changed files not explained here",
    plan: {
      title: "Related plan", fileDesc: "The plan this change carries out.",
      touched: (n, m) => `${n} / ${m} plan steps touch this change`,
      status: { draft: "Draft", approved: "Approved", "in-progress": "In progress", done: "Done" },
      states: { todo: "To do", doing: "Doing", done: "Done", blocked: "Blocked" },
    },
    tests: {
      title: "Test results", notRun: "Tests not run", passed: "passed", skipped: "skipped",
      scope: "Scope", scopes: { full: "Whole repo", package: "Whole package", related: "Related specs only" },
      command: "Command", failedHead: "Failed tests", failedNone: "No test failed.",
      earlier: "Earlier run", cause: "Cause",
      changesHead: "Tests added or edited in this change",
      specDesc: "Spec file with tests added or edited in this change.",
      kinds: { added: "Added", modified: "Modified" },
    },
    review: {
      title: "Review", findings: "Findings", noFindings: "No fault found.",
      claims: "Claims of the description", beforeMerge: "Before merge", read: "What was read",
      readKinds: { full: "Read in full", partly: "Read in part", notRead: "Not read" },
      severities: { high: "High", medium: "Medium", low: "Low" },
      statuses: { proven: "Proven", suspected: "Suspected" },
      holds: { yes: "Holds", no: "Does not hold", unproven: "Unproven" },
      scenario: "Scenario", evidence: "Checked", fix: "Fix", proof: "Proof",
      findingDesc: "Where this fault is.", claimDesc: "The place that checks this claim.",
    },
    features: "Features affected", plain: "In plain terms",
    behavior: {
      title: "Behaviour before and after",
      trigger: "When", before: "Before", after: "After",
      noBefore: "There was no behaviour before — this is new.",
      noAfter: "This behaviour is gone now.",
      unknownBefore: "The behaviour before could not be established from the base code.",
      unknownAfter: "The behaviour after could not be established.",
      evidence: "Evidence", untraced: "Not established",
      kinds: { main: "Main path", error: "Error", edge: "Edge case", wait: "Waiting", retry: "Retry" },
    },
    endToEnd: {
      title: "End-to-end flow",
      changed: "Changed", before: "Before:", detail: "Technical detail",
      terms: "Technical terms", untraced: "Not traced",
      branches: { main: "Main path", error: "Error", wait: "Waiting", retry: "Retry" },
    },
    components: {
      title: "Components",
      what: "What it is and does", receives: "Receives", handsOn: "Hands on",
      talksTo: "Talks to", none: "No other component",
      appearsIn: "Appears in", onStep: "Components", step: "step",
      external: "External",
    },
    coverage: {
      title: "Changed files and coverage",
      summary: (main, hunks, excluded) => `${main} main source files covered (${hunks} hunks); ${excluded} files excluded from coverage.`,
      mainTitle: "Main source covered", excludedTitle: "Excluded from coverage",
      note: "Configuration counts as main source; tests, formal specifications, and the other classes named above stay out of coverage.",
      statuses: { added: "Added", modified: "Modified", deleted: "Deleted", renamed: "Renamed" },
      reasons: {
        generated: "Generated file", lockfile: "Lockfile", vendored: "Vendored third-party code",
        build: "Build output", snapshot: "Test snapshot", binary: "Binary file",
        test: "Test file", formal: "Formal specification or proof",
      },
    },
    codeReaders: "For readers of code",
    lenses: { creational: "Creational", structural: "Structural", behavioral: "Behavioral" },
    edits: "Edits",
    diagram: "Diagram", flows: "Flows",
    groups: { added: "Added", modified: "Modified", removed: "Removed" },
  },
};
