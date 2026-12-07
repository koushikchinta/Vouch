export type CodingTask = {
  id: string;
  title: string;
  prompt: string;
  language: string;
  code: string;
  status: "active" | "submitted";
  revision: number;
  submissions: { code: string; language: string; revision: number }[];
};
export type CodingAction = "hint" | "help" | "submit";
export type NotepadHandle = {
  flush: () => Promise<CodingTask>;
  show: () => void;
};
