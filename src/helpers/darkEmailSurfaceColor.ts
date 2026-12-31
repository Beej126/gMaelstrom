type EmailRgb = [number, number, number];

const parseOpaqueEmailColor = (value: string): EmailRgb | null => {
  const probe = document.createElement('span');
  probe.style.color = value;
  const match = probe.style.color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  return match ? [Number(match[1]), Number(match[2]), Number(match[3])] : null;
};

const emailLuminance = (color: EmailRgb): number => {
  const channels = color.map(value => {
    const channel = value / 255;
    return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
};

const emailContrast = (foreground: EmailRgb, background: EmailRgb): number => {
  const values = [emailLuminance(foreground), emailLuminance(background)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05);
};

// Preserve colored text when readable and blend toward white only as much as
// necessary. Neutral text continues to use the message's default text color.
export function adaptEmailTextColor(foreground: string, background: string): string {
  if (!foreground || !background) return '';
  const text = parseOpaqueEmailColor(foreground);
  const surface = parseOpaqueEmailColor(background);
  if (!text || !surface || Math.max(...text) - Math.min(...text) <= 32) return '';
  if (emailContrast(text, surface) >= 4.5) return foreground;
  if (emailContrast([255, 255, 255], surface) < 4.5) return '';
  let low = 0;
  let high = 1;
  for (let i = 0; i < 12; i++) {
    const amount = (low + high) / 2;
    const candidate = text.map(channel => Math.round(channel + (255 - channel) * amount)) as EmailRgb;
    if (emailContrast(candidate, surface) >= 4.5) high = amount;
    else low = amount;
  }
  const result = text.map(channel => Math.round(channel + (255 - channel) * high));
  return `rgb(${result.join(', ')})`;
}

// Preserve the contrast between neutral light surfaces in a dark theme.
// Other colors continue to inherit the application's background.
export function darkEmailSurfaceColor(value: string): string {
  if (!value) return '';
  const probe = document.createElement('span');
  probe.style.color = value;
  const match = probe.style.color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (!match) return '';
  const channels = match.slice(1).map(Number);
  const lightest = Math.max(...channels);
  const darkest = Math.min(...channels);
  if (darkest < 200 || lightest - darkest > 12) return '';
  const gray = Math.min(76, Math.round(41 + (255 - (channels[0] + channels[1] + channels[2]) / 3)));
  return `rgb(${gray}, ${gray}, ${gray})`;
}

// Preserve only opaque, explicitly paired foreground and colored background
// values whose contrast remains readable when rendered together.
export function hasReadableEmailColorPair(foreground: string, background: string, minimumContrast = 4.5): boolean {
  const text = parseOpaqueEmailColor(foreground);
  const fill = parseOpaqueEmailColor(background);
  if (!text || !fill || Math.max(...fill) - Math.min(...fill) <= 12) return false;
  return emailContrast(text, fill) >= minimumContrast;
}

// Dark neutral link text is often a linked headline, not a blue call to action.
export function isDarkNeutralEmailColor(value: string): boolean {
  if (!value) return false;
  const probe = document.createElement('span');
  probe.style.color = value;
  const match = probe.style.color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
  if (!match) return false;
  const channels = match.slice(1).map(Number);
  return Math.max(...channels) <= 100 && Math.max(...channels) - Math.min(...channels) <= 32;
}
