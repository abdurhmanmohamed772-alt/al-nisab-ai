/**
 * @license
 * SPDX-License-Identifier: Apache-2.0
 */

interface NisabLogoProps {
  size?: 'sm' | 'md';
  tone?: 'dark' | 'light';
}

export function NisabLogo({ size = 'md', tone = 'dark' }: NisabLogoProps) {
  const iconDimensions = size === 'sm' ? 'h-8 w-8' : 'h-9 w-9';
  const arabicSize = size === 'sm' ? 'text-base' : 'text-lg';
  const englishSize = size === 'sm' ? 'text-xs' : 'text-sm';
  const primaryText = tone === 'light' ? 'text-white' : 'text-[#123B70]';
  const accentText = tone === 'light' ? 'text-[#E8F2FF]' : 'text-[#2878D0]';
  const dividerText = tone === 'light' ? 'text-white/35' : 'text-[#CBD5E1]';

  return (
    <span className="inline-flex items-center gap-2.5 select-none whitespace-nowrap shrink-0">
      <svg
        viewBox="0 0 44 44"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
        className={`${iconDimensions} shrink-0`}
        aria-hidden="true"
      >
        <rect width="44" height="44" rx="10" fill="#123B70" />
        <rect
          x="1.5"
          y="1.5"
          width="41"
          height="41"
          rx="8.5"
          stroke="#2878D0"
          strokeOpacity="0.65"
          strokeWidth="1.2"
        />
        <path d="M22 6.5L26 10.5L22 14.5L18 10.5L22 6.5Z" fill="#2878D0" />
        <rect x="9" y="15.5" width="26" height="2.6" rx="1.3" fill="#FFFFFF" />
        <path
          d="M11 33V20.5H15.2L22 28.4V20.5H25.8V33H21.6L14.8 25.1V33H11Z"
          fill="#FFFFFF"
        />
        <rect x="28.5" y="20.5" width="4.8" height="12.5" rx="1.4" fill="#2878D0" />
        <rect x="11" y="35.5" width="22.3" height="2.4" rx="1.2" fill="#E8F2FF" />
      </svg>

      <span className="inline-flex items-baseline gap-2 leading-none">
        <span className={`${arabicSize} font-bold ${primaryText}`}>نِصاب</span>
        <span className={`${englishSize} ${dividerText}`} aria-hidden="true">
          |
        </span>
        <span dir="ltr" className={`${englishSize} font-bold ${accentText}`}>
          Al-Nisab AI
        </span>
      </span>
    </span>
  );
}
