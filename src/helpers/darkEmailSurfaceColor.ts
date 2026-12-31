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
export function hasReadableEmailColorPair(foreground: string, background: string): boolean {
  const parse = (value: string): number[] | null => {
    const probe = document.createElement('span');
    probe.style.color = value;
    const match = probe.style.color.match(/^rgb\(\s*(\d+)\s*,\s*(\d+)\s*,\s*(\d+)\s*\)$/i);
    return match ? match.slice(1).map(Number) : null;
  };
  const text = parse(foreground);
  const fill = parse(background);
  if (!text || !fill || Math.max(...fill) - Math.min(...fill) <= 12) return false;
  const luminance = (color: number[]): number => {
    const channels = color.map(value => {
      const channel = value / 255;
      return channel <= 0.04045 ? channel / 12.92 : ((channel + 0.055) / 1.055) ** 2.4;
    });
    return 0.2126 * channels[0] + 0.7152 * channels[1] + 0.0722 * channels[2];
  };
  const values = [luminance(text), luminance(fill)];
  return (Math.max(...values) + 0.05) / (Math.min(...values) + 0.05) >= 4.5;
}
