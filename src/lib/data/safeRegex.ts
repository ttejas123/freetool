/*
 * Checks a user's regular expression before it is used. A running regex cannot be interrupted in
 * JavaScript, so patterns that can take exponential time are refused up front: back-references,
 * and groups that repeat while containing a repeat or an alternation ((a+)+, (a|aa)+).
 * Shared by the Data Converter and the Diff Checker.
 */
export const MAX_PATTERN = 300;

/** A readable reason the pattern is refused, or null when it may be used. */
export const patternProblem = (pattern: string, flags = ''): string | null => {
  if (pattern.length > MAX_PATTERN) return `The pattern is longer than ${MAX_PATTERN} characters.`;
  if (/\\[1-9]|\\k</.test(pattern)) return 'Back-references (\\1, \\k<name>) are not allowed in patterns.';
  if (/\((?:[^()\\]|\\.)*(?:[+*]|\{\d+,?\d*\})(?:[^()\\]|\\.)*\)\s*(?:[+*]|\{\d+,?\d*\})/.test(pattern) || /\((?:[^()\\]|\\.)*\|(?:[^()\\]|\\.)*\)\s*[+*]/.test(pattern))
    return 'This pattern repeats a group that itself repeats, which can take forever on some text. Simplify it.';
  try {
    new RegExp(pattern, flags);
  } catch (e) {
    return `The pattern is not valid: ${(e as Error).message.replace(/^Invalid regular expression: /, '')}`;
  }
  return null;
};
