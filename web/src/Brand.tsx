export function SuiMark({ size = 24 }: { size?: number }) {
  return (
    <svg width={size} height={size} viewBox="0 0 32 32" fill="none" aria-hidden="true">
      <path
        d="M16 3.5C13.8 7 7 14.1 7 20a9 9 0 0 0 18 0c0-5.9-6.8-13-9-16.5Z"
        stroke="currentColor"
        strokeWidth="1.8"
      />
      <path
        d="M10 21c2-3.5 4.5-4.5 6-2 2 3.5 4.2 3.5 6 1"
        stroke="currentColor"
        strokeWidth="1.8"
        strokeLinecap="round"
      />
    </svg>
  );
}

export function NemoBrand() {
  return (
    <>
      <img src="/brand/nemo-mark.png" alt="" width="30" height="30" />
      <span>Nemo</span>
    </>
  );
}
