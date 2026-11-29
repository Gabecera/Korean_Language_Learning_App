import data from './words.json';

export type Word = {
  id: string;
  word: string;
  meaning: string;
  sentenceKo: string; // 해요체
  sentenceEn: string;
};

export type Group = {
  id: string;
  name: string;
  words: Word[];
};

// Edit the words in words.json. The audio script reads the same file.
export const groups: Group[] = data.groups;

// The group the review screen uses. Change [0] to [1] to study the TOPIK words.
export const group = groups[0];
