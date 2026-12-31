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
