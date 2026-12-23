import React from 'react';

export function KhipuLogo({ size = 24, className = '' }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role="img"
      aria-label="Khipu mark"
      className={className}
    >
      <path d="M4 7H24" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" />
      <path d="M8.5 7V21" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" opacity="0.88" />
      <path d="M14 7V23.5" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" opacity="0.88" />
      <path d="M19.5 7V19" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" opacity="0.88" />
      <circle cx="8.5" cy="13.5" r="2.4" fill="#E5511E" />
      <circle cx="14" cy="19" r="2.4" fill="#1A8A5A" />
      <circle cx="19.5" cy="12.5" r="2.4" fill="#1F5FA6" />
    </svg>
  );
}
