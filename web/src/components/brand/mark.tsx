/** The app's own mark, a pulse. The same line is in `src/app/icon.svg`, which the phone icons are made from. */
export function Mark({ size = 24 }: { size?: number }) {
  return (
    <svg
      aria-hidden
      fill="none"
      height={size}
      stroke="currentColor"
      strokeLinecap="round"
      strokeLinejoin="round"
      strokeWidth="34"
      viewBox="88 92 336 336"
      width={size}
    >
      <path d="M112 272h64l40-120 72 216 44-132 16 36h52" />
    </svg>
  );
}
