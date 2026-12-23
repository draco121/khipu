import React from 'react';

export function VigillLogo({ size = 24, className = '', decorative = true }) {
  return (
    <svg
      width={size}
      height={size}
      viewBox="0 0 28 28"
      fill="none"
      role={decorative ? undefined : 'img'}
      aria-hidden={decorative ? 'true' : undefined}
      aria-label={decorative ? undefined : 'Vigill mark'}
      className={className}
    >
      <path
        d="M4 6L14 23.5L24 6"
        stroke="currentColor"
        strokeWidth="2.6"
        strokeLinecap="square"
        strokeLinejoin="miter"
      />
      <path
        d="M7.5 11.5L14 7.5L20.5 11.5L14 15.5Z"
        fill="#F4F1EA"
        stroke="currentColor"
        strokeWidth="2"
        strokeLinejoin="miter"
      />
      <rect
        x="11.75"
        y="9.25"
        width="4.5"
        height="4.5"
        fill="#FF5A1F"
        stroke="#0D0D0D"
        strokeWidth="1.2"
      />
    </svg>
  );
}
