export function formatPlayerName(name: string, isOverseas?: boolean): string {
  if (!name) return '';
  if (isOverseas && !name.includes('(OS)')) {
    return `${name} (OS)`;
  }
  return name;
}

export function formatNationality(isOverseas?: boolean): string {
  return isOverseas ? 'Overseas' : 'Indian';
}
