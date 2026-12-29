/** Folder name for a game. Shared with the New game screen, so it shows the real folder. */
export const slug = (name: string) => {
  const s = name.trim().toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 40).replace(/^-|-$/g, '');
  return /^(con|prn|aux|nul|com\d|lpt\d)$/.test(s) ? `${s}-game` : s; // names Windows does not allow for folders
};
