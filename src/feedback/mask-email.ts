export function maskEmail(email: string): string {
  const at = email.lastIndexOf('@');
  if (at <= 0 || at === email.length - 1) {
    return '****';
  }
  const local = email.slice(0, at);
  const domain = email.slice(at + 1);
  const visibleLocal = local.slice(0, Math.min(2, local.length - 1));
  return `${visibleLocal}****@${domain[0]}****.***`;
}
