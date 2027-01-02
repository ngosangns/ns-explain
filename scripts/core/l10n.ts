// Copy shared by every template: the comment layer and the file view. Vietnamese is the default.

import type { Lang } from "./template.ts";

export interface SharedCopy {
  viewFile: string;
  sections: string;
  close: string;
  noCode: string;
  baseVersion: string;
  comments: Record<string, string>;
  theme: { label: string; system: string; light: string; dark: string };
  chat: Record<"sending" | "notSent" | "typing" | "latest" | "open" | "title" | "placeholder" | "send" | "you" | "agent" | "listening" | "working" | "away" | "standin" | "answering" | "copyAgent" | "stopped" | "offline" | "copy" | "copied" | "copyFailed" | "failed" | "attach" | "empty", string>;
  lightbox: { open: string; close: string; previous: string; next: string };
  path: { copy: string; copied: string };
}

export const SHARED_COPY: Record<Lang, SharedCopy> = {
  vi: {
    viewFile: "Xem file",
    sections: "Mục lục",
    close: "Đóng",
    noCode: "Trang này không kèm mã của file.",
    baseVersion: "Bản trước khi sửa",
    theme: { label: "Giao diện", system: "Theo hệ thống", light: "Sáng", dark: "Tối" },
    chat: {
      sending: "Đang gửi…", notSent: "Chưa gửi được", typing: "Agent đang soạn trả lời", latest: "Tin mới ↓",
      open: "Chat", title: "Chat với agent", placeholder: "Hỏi hoặc yêu cầu sửa trang…", send: "Gửi", you: "Bạn", agent: "Agent",
      listening: "Agent đang nghe.",
      working: "Agent đã nhận tin và đang làm.",
      away: "Lúc này không ai trả lời được từ trang này. Sao chép tin nhắn rồi dán cho agent; tin vẫn được giữ lại cho lần agent nghe tiếp.",
      standin: "Agent đang không nghe trực tiếp. Bạn cứ gửi: một bản sao chỉ đọc của agent sẽ trả lời; yêu cầu sửa được giữ lại cho agent.",
      answering: "Bản sao chỉ đọc của agent đang trả lời…",
      copyAgent: "Agent (bản chỉ đọc)",
      stopped: "Máy chủ xem trang đã tắt. Tải lại trang nếu agent đã bật lại, hoặc sao chép tin nhắn rồi dán cho agent.",
      offline: "Trang này mở từ file hoặc web tĩnh nên không nối với agent. Sao chép tin nhắn rồi dán cho agent.",
      copy: "Sao chép tin nhắn", copied: "Đã sao chép", copyFailed: "Không sao chép được", failed: "Gửi không được",
      attach: "Gửi kèm bình luận chưa gửi", empty: "Chưa có tin nhắn.",
    },
    lightbox: { open: "Phóng to", close: "Đóng", previous: "Ảnh trước", next: "Ảnh sau" },
    path: { copy: "Sao chép đường dẫn", copied: "Đã sao chép" },
    comments: {
      comment: "Bình luận", placeholder: "Viết bình luận…", hint: "Ctrl+Enter để lưu",
      save: "Lưu", cancel: "Hủy", edit: "Sửa", remove: "Xóa",
      copy: "Sao chép bình luận", copied: "Đã sao chép", copyFailed: "Không sao chép được",
      copyEmpty: "Chưa có bình luận. Rê chuột vào một đoạn, hoặc bôi đen chữ, để thêm.",
      list: "Bình luận", sentComments: "Đã gửi bình luận:", jump: "Đến chỗ này", clear: "Xóa tất cả",
      clearConfirm: "Bấm lại để xóa hết", close: "Đóng",
      selected: "Đoạn đã chọn", locTitle: "Tiêu đề", locSummary: "Tóm tắt",
      locParagraph: "Đoạn", locItem: "Mục", locDiagram: "Sơ đồ",
      locPopover: "Giải thích chi tiết", locFile: "Xem file",
    },
  },
  en: {
    viewFile: "View file",
    sections: "Contents",
    close: "Close",
    noCode: "The code of this file is not in this page.",
    baseVersion: "Base version",
    theme: { label: "Theme", system: "Follow system", light: "Light", dark: "Dark" },
    chat: {
      sending: "Sending…", notSent: "Not sent", typing: "The agent is writing a reply", latest: "New messages ↓",
      open: "Chat", title: "Chat with the agent", placeholder: "Ask a question or request an edit…", send: "Send", you: "You", agent: "Agent",
      listening: "The agent is listening.",
      working: "The agent got your message and is working.",
      away: "Nobody can answer from this page right now. Copy your message and paste it to the agent; it is also kept for when the agent listens again.",
      standin: "The agent is not listening right now. Send anyway: a read-only copy of it answers, and requests for changes are kept for the agent.",
      answering: "A read-only copy of the agent is answering…",
      copyAgent: "Agent (read-only copy)",
      stopped: "The page server has stopped. Reload the page if the agent started it again, or copy your message and paste it to the agent.",
      offline: "This page was opened from a file or a static site, so it has no agent. Copy your message and paste it to the agent.",
      copy: "Copy message", copied: "Copied", copyFailed: "Copy failed", failed: "Send failed",
      attach: "Send the unsent comments too", empty: "No messages yet.",
    },
    lightbox: { open: "Enlarge", close: "Close", previous: "Previous", next: "Next" },
    path: { copy: "Copy path", copied: "Copied" },
    comments: {
      comment: "Comment", placeholder: "Write a comment…", hint: "Ctrl+Enter to save",
      save: "Save", cancel: "Cancel", edit: "Edit", remove: "Delete",
      copy: "Copy comments", copied: "Copied", copyFailed: "Copy failed",
      copyEmpty: "No comments yet. Hover a block, or select text, to add one.",
      list: "Comments", sentComments: "Sent comments:", jump: "Jump to", clear: "Clear all",
      clearConfirm: "Click again to clear", close: "Close",
      selected: "Selected text", locTitle: "Title", locSummary: "Summary",
      locParagraph: "Paragraph", locItem: "Item", locDiagram: "Diagram",
      locPopover: "Detail popover", locFile: "File view",
    },
  },
};
