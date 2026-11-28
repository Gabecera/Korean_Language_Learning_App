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

export const groups: Group[] = [
  {
    id: 'mimetic',
    name: '의성어 · 의태어',
    words: [
      { id: 'banjjak', word: '반짝반짝', meaning: 'sparkling, twinkling',
        sentenceKo: '밤하늘에 별이 반짝반짝 빛나요.', sentenceEn: 'The stars are twinkling in the night sky.' },
      { id: 'dugeun', word: '두근두근', meaning: 'heart pounding',
        sentenceKo: '면접 전에 가슴이 두근두근해요.', sentenceEn: 'My heart is pounding before the interview.' },
      { id: 'kkubeok', word: '꾸벅꾸벅', meaning: 'nodding off',
        sentenceKo: '수업 시간에 꾸벅꾸벅 졸았어요.', sentenceEn: 'I kept nodding off in class.' },
      { id: 'salgeum', word: '살금살금', meaning: 'tiptoeing, sneaking quietly',
        sentenceKo: '고양이가 살금살금 다가와요.', sentenceEn: 'The cat is sneaking closer.' },
      { id: 'kkamppak', word: '깜빡깜빡', meaning: 'blinking; being forgetful',
        sentenceKo: '요즘 자꾸 깜빡깜빡해요.', sentenceEn: 'I keep forgetting things lately.' },
      { id: 'eonggeum', word: '엉금엉금', meaning: 'crawling slowly',
        sentenceKo: '거북이가 엉금엉금 기어가요.', sentenceEn: 'The turtle is slowly crawling along.' },
    ],
  },
  {
    // Attitude / speaker's-intent words from the 102nd TOPIK II mock review
    id: 'topik-attitude',
    name: 'TOPIK 태도 어휘',
    words: [
      { id: 'chokgu', word: '촉구하다', meaning: 'to urge, to call for (action)',
        sentenceKo: '시민 단체가 정부에 빠른 대책을 촉구했어요.', sentenceEn: 'A civic group urged the government to act quickly.' },
      { id: 'nakgwan', word: '낙관하다', meaning: 'to be optimistic about',
        sentenceKo: '전문가들은 내년 경제를 낙관하고 있어요.', sentenceEn: 'Experts are optimistic about next year’s economy.' },
      { id: 'gyeokryeo', word: '격려하다', meaning: 'to encourage, to cheer on',
        sentenceKo: '선생님이 시험 전에 학생들을 격려해 주셨어요.', sentenceEn: 'The teacher encouraged the students before the exam.' },
      { id: 'dangbu', word: '당부하다', meaning: 'to earnestly ask, to urge (as a request)',
        sentenceKo: '할머니가 길 조심하라고 여러 번 당부하셨어요.', sentenceEn: 'Grandma asked me again and again to be careful on the road.' },
      { id: 'nayeol', word: '나열하다', meaning: 'to list, to enumerate',
        sentenceKo: '발표에서 장점만 나열하면 설득력이 떨어져요.', sentenceEn: 'If you only list the advantages in a presentation, it’s less convincing.' },
      { id: 'nunsal', word: '눈살을 찌푸리다', meaning: 'to frown (in disapproval)',
        sentenceKo: '지하철에서 큰 소리로 통화하는 사람 때문에 다들 눈살을 찌푸렸어요.', sentenceEn: 'Everyone frowned at the person talking loudly on the phone on the subway.' },
      { id: 'sombangmangi', word: '솜방망이', meaning: 'slap on the wrist (too-light punishment)',
        sentenceKo: '음주 운전 처벌이 솜방망이라는 비판이 많아요.', sentenceEn: 'Many people criticize the punishment for drunk driving as a slap on the wrist.' },
    ],
  },
];

// The group the review screen uses. Change [0] to [1] to study the TOPIK words.
export const group = groups[0];
