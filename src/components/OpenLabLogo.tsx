import React from 'react';

export const OpenLabLogo: React.FC<{ size?: number; className?: string }> = ({ size = 28, className = '' }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 28 28"
    fill="none"
    xmlns="http://www.w3.org/2000/svg"
    className={className}
    style={{ color: 'var(--accent)' }}
    aria-label="OpenLab Logo"
  >
    {/* Outer open hexagon / orbital lab frame */}
    <path
      d="M14 2.5L23.96 8.25V15.2M23.96 19.75L14 25.5L4.04 19.75V8.25L10.2 4.69"
      stroke="currentColor"
      strokeWidth="2.1"
      strokeLinecap="round"
      strokeLinejoin="round"
    />
    {/* Inner crystal prism / AI core */}
    <path
      d="M14 7.5L19.5 14L14 20.5L8.5 14L14 7.5Z"
      fill="currentColor"
      fillOpacity="0.18"
      stroke="currentColor"
      strokeWidth="1.7"
      strokeLinejoin="round"
    />
    {/* Central spark node */}
    <circle cx="14" cy="14" r="2.2" fill="currentColor" />
  </svg>
);
