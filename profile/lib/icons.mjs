import * as simpleIcons from 'simple-icons';

// Clean 24x24 line icons for brands or symbols missing from simple-icons.
const LINE_ICONS = {
  openai: `
    <path d="M12 3.2c2.1 0 3.9 1.3 4.6 3.2a4.9 4.9 0 0 1 3.7 4.7c0 1.4-.6 2.7-1.6 3.6a4.9 4.9 0 0 1-4.2 5.9c-1.1.2-2.2 0-3.2-.5a4.9 4.9 0 0 1-6.5-2.6c-.4-.9-.5-1.9-.3-2.9A4.9 4.9 0 0 1 7.2 7c.5-2.2 2.5-3.8 4.8-3.8Z" fill="none" stroke="COLOR" stroke-width="1.7" stroke-linejoin="round"/>
    <path d="M12 7.5 16 9.8v4.4L12 16.5l-4-2.3V9.8Z" fill="none" stroke="COLOR" stroke-width="1.6" stroke-linejoin="round"/>
    <circle cx="12" cy="12" r="1.4" fill="COLOR"/>
  `,
  linkedin: `
    <rect x="3.5" y="3.5" width="17" height="17" rx="3" fill="none" stroke="COLOR" stroke-width="1.8"/>
    <circle cx="8.2" cy="8.2" r="1.15" fill="COLOR"/>
    <path d="M8.2 11v5.6M12.2 16.6V11M12.2 13.1c0-1.4 1-2.2 2.3-2.2s2.1.8 2.1 2.3v3.4" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  email: `
    <rect x="3" y="5.5" width="18" height="13" rx="2.2" fill="none" stroke="COLOR" stroke-width="1.8"/>
    <path d="m4.2 7 7.8 5.6L19.8 7" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/>
  `,
  pin: `
    <path d="M12 21s-6.5-5.6-6.5-10.5a6.5 6.5 0 1 1 13 0C18.5 15.4 12 21 12 21Z" fill="none" stroke="COLOR" stroke-width="1.8" stroke-linejoin="round"/>
    <circle cx="12" cy="10.5" r="2.2" fill="none" stroke="COLOR" stroke-width="1.8"/>
  `,
  fallback: `
    <rect x="4" y="4" width="7" height="7" rx="1.5" fill="none" stroke="COLOR" stroke-width="1.8"/>
    <rect x="13" y="4" width="7" height="7" rx="1.5" fill="none" stroke="COLOR" stroke-width="1.8"/>
    <rect x="4" y="13" width="7" height="7" rx="1.5" fill="none" stroke="COLOR" stroke-width="1.8"/>
    <rect x="13" y="13" width="7" height="7" rx="1.5" fill="COLOR" opacity="0.5"/>
  `,
};

export function renderIcon(slug, { x, y, size, color }) {
  const key = slug ? `si${slug[0].toUpperCase()}${slug.slice(1)}` : '';
  const icon = key ? simpleIcons[key] : undefined;
  const scale = size / 24;

  if (icon) {
    return `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})"><path d="${icon.path}" fill="${color}"/></g>`;
  }

  const line = (LINE_ICONS[slug] ?? LINE_ICONS.fallback).replaceAll('COLOR', color);
  return `<g transform="translate(${x} ${y}) scale(${scale.toFixed(4)})">${line}</g>`;
}
