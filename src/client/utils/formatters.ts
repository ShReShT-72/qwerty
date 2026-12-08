export function formatPlayerName(name: string): string {
  return name ?? '';
}

export function formatNationality(isOverseas?: boolean): string {
  return isOverseas ? 'Overseas' : 'Indian';
}
