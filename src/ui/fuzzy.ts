function isWordStart(text: string, index: number): boolean {
  if (index === 0) return true;
  const previous = text[index - 1]!;
  const current = text[index]!;
  return !/[a-z0-9]/i.test(previous) || (/[a-z]/.test(previous) && /[A-Z]/.test(current));
}

function tokenScore(token: string, text: string): number | null {
  const lower = text.toLowerCase();
  const at = lower.indexOf(token);
  if (at >= 0) return token.length * 4 + (isWordStart(text, at) ? 8 : 0) + (at === 0 ? 4 : 0);
  let score = 0;
  let from = 0;
  let previous = -2;
  for (const char of token) {
    const index = lower.indexOf(char, from);
    if (index < 0) return null;
    score += isWordStart(text, index) ? 5 : index === previous + 1 ? 3 : index - previous > 4 && previous >= 0 ? -1 : 1;
    previous = index;
    from = index + 1;
  }
  return score >= token.length * 2 ? score : null;
}

export function fuzzyScore(query: string, text: string): number | null {
  const tokens = query.toLowerCase().split(/\s+/).filter(Boolean);
  let total = 0;
  for (const token of tokens) {
    const score = tokenScore(token, text);
    if (score === null) return null;
    total += score;
  }
  return total;
}
