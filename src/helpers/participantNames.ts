export const normalizeParticipantName = (value: string): string | null => {
  const name = value.trim().toLowerCase();
  return name && !/[\s@<>]/.test(name) ? name : null;
};

export const formatParticipantAddress = (address: string | undefined, names: string[]): string => {
  if (!address) return '';
  const at = address.lastIndexOf('@');
  if (at <= 0) return address;
  const local = address.slice(0, at);
  if (!names.includes(local.toLowerCase())) return local;
  const domain = address.slice(at + 1);
  const lastDot = domain.lastIndexOf('.');
  return lastDot > 0 ? `${local}@${domain.slice(0, lastDot)}` : address;
};
