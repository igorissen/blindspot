/** The letter on a Player's avatar: the first character of their Nickname, as on the canvas. */
export function initialOf(nickname: string): string {
  return [...nickname][0].toUpperCase();
}
