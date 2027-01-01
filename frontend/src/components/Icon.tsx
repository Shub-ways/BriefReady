const PATHS = {
  check: "M5 12.5l4.5 4.5L19 7.5",
  question: "M9 9a3 3 0 1 1 4.2 2.8c-.8.4-1.2 1-1.2 2M12 17.5v.01",
  gap: "M12 7v6M12 16.5v.01",
  ban: "M6 6l12 12",
  branch: "M7 5v14M7 12h6a4 4 0 0 0 4-4V5M14.5 7.5L17 5l2.5 2.5",
  star: "M12 4.5l2.3 4.8 5.2.7-3.8 3.6.9 5.2-4.6-2.5-4.6 2.5.9-5.2L4.5 10l5.2-.7z",
  copy: "M9 9h10v10H9zM5 15V5h10",
  download: "M12 4v11M7 10.5l5 5 5-5M5 20h14",
  reset: "M5 5v5h5M5.5 10a7 7 0 1 1-.5 4",
  plus: "M12 5v14M5 12h14",
  close: "M6 6l12 12M18 6L6 18",
  target: "M12 3v4M12 17v4M3 12h4M17 12h4",
  warning: "M12 4L2.5 20h19zM12 10v4.5M12 17.2v.01",
  info: "M12 11v6M12 7.5v.01",
  previous: "M14.5 6l-6 6 6 6",
  next: "M9.5 6l6 6-6 6",
  print: "M7 9V4h10v5M7 17H4V9h16v8h-3M7 14h10v6H7z",
  save: "M5 4h11l3 3v13H5zM8 4v5h7V4M8 20v-6h8v6",
  open: "M3 19V6h6l2 2h8v3M3 19l3-8h16l-3 8z",
  reply: "M4 5h16v11H11l-4.5 4V16H4z",
  half: "M12 4v16M12 4a8 8 0 0 1 0 16",
  edit: "M4 20l1-4L16 5l3 3L8 19z",
} as const;

export type IconName = keyof typeof PATHS;

const CIRCLED: IconName[] = ["question", "gap", "ban", "target", "info"];

/** Decorative only: the text next to it always carries the meaning. */
export function Icon({ name }: { name: IconName }) {
  return (
    <svg className="icon" viewBox="0 0 24 24" aria-hidden="true">
      {CIRCLED.includes(name) && <circle cx="12" cy="12" r={name === "target" ? 6 : 9.5} />}
      <path d={PATHS[name]} />
    </svg>
  );
}
