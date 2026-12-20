/** The Studio mark: two tiles that read as an S. The same drawing is public/favicon.svg; change both together. */
export const Mark = ({ className = "size-6" }: { className?: string }) => (
  <svg viewBox="0 0 32 32" aria-hidden className={`shrink-0 ${className}`}>
    <rect x="0.5" y="0.5" width="31" height="31" rx="6.5" fill="#0f0e0d" stroke="#3d3a35" />
    <path d="M13 7H25v4.5a4 4 0 0 1-4 4H7V13a6 6 0 0 1 6-6z" fill="#fafaf9" />
    <path d="M11 16.5H25V19a6 6 0 0 1-6 6H7v-4.5a4 4 0 0 1 4-4z" fill="#c9a961" />
  </svg>
);
