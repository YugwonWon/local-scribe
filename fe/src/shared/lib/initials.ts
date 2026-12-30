/** 동그라미 안에 넣는 글자. 아직 이름이 없는 화자("화자_003")는 번호만 보여 준다. */
export function initials(name = "", letters = 2): string {
  const t = name.trim();
  if (!t) return "?";
  const unnamed = /^(?:화자|Speaker)[_ ]?0*(\d+)$/.exec(t);
  if (unnamed) return unnamed[1];
  if (/^[ㄱ-힝]+/.test(t)) return t.slice(-2).slice(0, letters);
  const parts = t.split(/\s+/);
  return (parts[0][0] + (parts[1]?.[0] ?? "")).slice(0, letters).toUpperCase();
}
