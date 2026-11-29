export type DayIdx = 1 | 2 | 3 | 4 | 5;
export type PeriodIdx = 1 | 2 | 3 | 4 | 5;
export type DayLabel = `${DayIdx}일차`;
export type PeriodLabel = `${PeriodIdx}교시`;
export type SlotKey = `${DayIdx}_${PeriodIdx}`;
export const slotKey = (d: DayIdx, p: PeriodIdx): SlotKey => `${d}_${p}`;

export interface NeisRow {
  year: string;
  semester: string;
  grade: string;
  curriculum: string;
  subject: string;
  room: string;
  track: string;
  ban: string;
  num: number;
  name: string;
  room2: string;
}

export interface ExamDay  { day: DayIdx; date: string | null; }
export interface ExamTime { day: DayIdx; period: PeriodIdx; time: string | null; }
export interface ExamRoom {
  id: string;
  banName: string;
  stuCount: number | null;
  maxClassSize: number | null;
  roomName: string;
  capacity: number;
  cols?: number;
  rows?: number;
  layoutDirection?: 'col' | 'row';
}
export const isExtraRoom = (r: ExamRoom): boolean =>
  r.id.startsWith('extra_') || (r.maxClassSize === null || r.maxClassSize === 0) || r.banName === '' || r.roomName.startsWith('별도');
export const isUsableRoom = (r: ExamRoom): boolean =>
  r.roomName !== '' && r.roomName !== '0' && r.capacity >= 0;

/**
 * 교시별 고사실 정원 예외 (slotIndex ➔ roomId ➔ 정원).
 * 특정 교시에만 한 고사실의 정원을 다르게 잡고 싶을 때 쓰며,
 * 값이 없는 칸은 고사실의 기본 정원(ExamRoom.capacity)을 그대로 따릅니다.
 */
export type SlotRoomCapacity = Record<number, Record<string, number>>;

/**
 * 정원을 무엇으로 잡을지.
 *  - 'room'  고사실 좌석 수 (이동수업 분반이 모여 앉을 때)
 *  - 'class' 그 반의 학생 수 (학급이 통째로 앉을 때)
 */
export type CapacityBasis = 'room' | 'class';

/** 교시별 정원 기준 예외. 없으면 교시 성격에 맞는 기본값을 씁니다. */
export type SlotCapacityBasis = Record<number, CapacityBasis>;

/**
 * 분반 이름 표기 방식 — 가나다(ko) / ABC(en) / 표시 안 함(none).
 * 학교마다 쓰는 방식이 다르고, 분반 이름을 아예 쓰지 않는 곳도 있습니다.
 */
export type BanLabelStyle = 'neis' | 'ko' | 'en' | 'none';

/** 교시별로 직접 지정한 분반 이름 (slotIndex ➔ roomId ➔ 표기). 비어 있으면 자동 표기를 씁니다. */
export type SlotBanLabels = Record<number, Record<string, string>>;

/** 교시별 표기 방식 예외 (slotIndex ➔ 방식). 없으면 설정의 기본 방식을 따릅니다. */
export type SlotBanLabelStyle = Record<number, BanLabelStyle>;

const KO_BAN_LETTERS = '가나다라마바사아자차카타파하거너더러머버서어저처커터'.split('');

/** 분반 번호(1부터)를 표기 글자로 바꿉니다. 범위를 넘으면 숫자를 그대로 씁니다. */
export const banLetter = (n: number, style: BanLabelStyle): string => {
  if (style === 'none') return '';
  if (style === 'neis') return String(n); // 편성현황 이름은 바깥에서 붙입니다.
  if (!Number.isFinite(n) || n < 1) return String(n);
  if (style === 'en') return n <= 26 ? String.fromCharCode(64 + n) : String(n);
  return KO_BAN_LETTERS[n - 1] ?? String(n);
};

/**
 * 해당 교시에 실제로 적용되는 고사실 정원.
 *
 * 우선순위
 *  1. 그 교시에만 지정한 정원 예외
 *  2. 전교생이 같은 상황인 교시 — 전원 응시(미응시 0명)이거나 전원 대기(응시 0명) —
 *     라면 그 반의 학생 수. 학생이 자기 반 교실에 그대로 앉으므로 정원도 반 인원이 기준입니다.
 *  3. 고사실 기본 정원
 */
/**
 * 교시에 맞는 기본 정원 기준.
 * 아무도 시험을 보지 않거나 학급이 통째로 앉는 칸은 '반 인원', 그 밖에는 '고사실 좌석'입니다.
 * 이동수업 분반(G1, J1 …)이 모여 앉는 칸에 반 인원을 쓰면 분반이 잘려 흩어집니다.
 */
export const defaultCapacityBasis = (
  room: ExamRoom,
  slot?: Pick<PlacementSlot, 'nonTakers' | 'takers'>,
  cellValue?: string
): CapacityBasis => {
  if (isExtraRoom(room) || !room.maxClassSize || room.maxClassSize <= 0) return 'room';
  if (slot && slot.takers === 0) return 'class';

  /*
   * 칸 이름 끝의 `N반` 은 학급이 아니라 **분반 순번**입니다.
   * `수학(4)-3반` 은 수학 세 번째 분반이지 3학년 3반이 아닙니다.
   *
   * 예전에는 이 숫자를 교실 번호와 그대로 견주었습니다. 그래서 세 번째 분반이
   * 우연히 3반 교실에 들어가면 그 방만 정원이 좌석 수에서 반 인원으로 바뀌었고,
   * 어느 분반이 어느 교실에 가느냐에 따라 정원이 오르내렸습니다.
   *
   * 학급이 통째로 제 교실에 앉는 교시에서만 이 규칙을 씁니다. 전원이 시험을
   * 보는 교시(미응시 0명)가 그런 때입니다. 그 밖에는 이동수업 분반이 모여
   * 앉는 것이므로 좌석 수가 기준입니다.
   */
  if (cellValue && slot && slot.nonTakers === 0) {
    const hyphen = cellValue.lastIndexOf('-');
    const banPart = hyphen === -1 ? '' : cellValue.slice(hyphen + 1).trim();
    if (banPart && banPart.replace('반', '') === room.banName.replace('반', '')) return 'class';
  }
  return 'room';
};

export const capacityForSlot = (
  room: ExamRoom,
  slotIndex: number,
  slotRoomCapacity?: SlotRoomCapacity,
  slot?: Pick<PlacementSlot, 'nonTakers' | 'takers'>,
  cellValue?: string,
  /** 사용자가 이 교시에 지정한 정원 기준. 없으면 교시 성격에 맞는 기본값을 씁니다. */
  basis?: CapacityBasis
): number => {
  const override = slotRoomCapacity?.[slotIndex]?.[room.id];
  if (override && override > 0) return override;

  const effective = basis ?? defaultCapacityBasis(room, slot, cellValue);
  if (effective === 'class' && !isExtraRoom(room) && room.maxClassSize && room.maxClassSize > 0) {
    return room.maxClassSize;
  }

  return room.capacity && room.capacity > 0 ? room.capacity : 28;
};

/**
 * 위 규칙으로 계산한 정원을 반영한 고사실 목록을 돌려줍니다.
 * 배치 로직 전체가 `room.capacity`를 읽으므로, 교시 단위 호출 앞에서 이 함수로
 * 한 번 감싸 주면 정원 규칙이 자동으로 반영됩니다.
 */
export const roomsForSlot = (
  rooms: ExamRoom[],
  slotIndex: number,
  slotRoomCapacity?: SlotRoomCapacity,
  slot?: Pick<PlacementSlot, 'nonTakers' | 'takers'>,
  /** 그 교시의 배치 줄. 어떤 분반이 앉는지 알아야 반 인원을 정원으로 쓸지 판단할 수 있습니다. */
  row?: Record<string, string>,
  basis?: CapacityBasis
): ExamRoom[] =>
  rooms.map(r => {
    const cap = capacityForSlot(r, slotIndex, slotRoomCapacity, slot, row?.[r.id], basis);
    return cap === r.capacity ? r : { ...r, capacity: cap };
  });

export interface SubjectSummary { subject: string; banCount: number; stuCount: number; }
export interface SubjectBan     { subject: string; room: string; stuCount: number; subjectSeq: number; }
export type SubjectBanKey = string;
export interface SubjectBanEntry extends SubjectBan { key: SubjectBanKey; index: number; }

export interface CompatGroup { subjects: string[]; banCount: number; stuCount: number; nonTakers: number; }

export interface Student { grade: string; ban: string; num: number; name: string; subjects: string[]; }
export type StudentKey = string;
export const studentKey = (s: { ban: string; num: number }): StudentKey => `${s.ban}${s.num}`;

export interface TimetableSlot { subjects: string[]; }
export type Timetable = Record<SlotKey, TimetableSlot>;
export type SlotStatus =
  | { kind: 'empty' }
  | { kind: 'ok' }
  | { kind: 'error'; code: 'NO_TIME' | 'NO_DATE' | 'CONFLICT' | 'UNKNOWN'; message: string };
export interface DayLoad { counts: [number, number, number, number, number, number]; error: string | null; }

export interface PlacementSlot {
  index: number;
  day: DayIdx; period: PeriodIdx;
  title: string;
  subjects: string[];
  banCounts: number[];
  banCountTotal: number;
  takers: number;
  nonTakers: number;
}
export type CellValue = string;
export const isWaitCell = (v: CellValue): boolean => Boolean(v && v.startsWith('대기'));
export const isForbiddenCell = (v: CellValue): boolean => v === '배치금지';
export const parseWaitCount = (v: CellValue): number => {
  if (!v) return 0;
  const match = v.match(/(\d+)\s*명/);
  if (match) return Number(match[1]);
  const nums = v.replace(/[^0-9]/g, '');
  return nums ? Number(nums) : 0;
};
export type PlacementGrid = Record<number, Record<string, CellValue>>;

export interface CellInfo {
  slotIndex: number; roomId: string; roomIndex: number;
  roomName: string; ban: string;
  day: DayIdx; period: PeriodIdx; title: string;
  allExamRemainCount: number;
  noExamRemainCount: number;
  examRemainCount: number;
  subject: CellValue; classRoom: string; stuCount: number;
}
export type PlacementErrorKey = '응시초과' | '응시미배치' | '미응시미배치' | '미응시초과' | 'OK' | '';
export interface SlotSummary {
  total:     { ban: number; takers: number; nonTakers: number };
  placed:    { ban: number; takers: number; nonTakers: number };
  remaining: { ban: number; takers: number; nonTakers: number };
  errorKey: PlacementErrorKey;
}

/**
 * 별도 고사장에서 따로 시험을 보는 학생 한 명.
 *
 * 틱이나 장애가 있어 따로 응시하고, 끝나면 답안지를 가져옵니다.
 * 소속 고사실 명단에는 그대로 남되 좌석은 받지 않습니다.
 * 명단에서 빼 버리면 담당 교사가 그 학생의 존재를 알 수 없습니다.
 */
export interface SeparateExaminer {
  /** 몇 번 별도실인지. 보통 2실을 운영하고 학교마다 다릅니다. */
  room: number;
  /**
   * 어느 시험에 적용할지.
   *  - 'all'  모든 시험을 별도실에서 봅니다.
   *  - 교시 번호 목록  그 교시만 별도실에서 봅니다 (한 과목만 따로 보는 경우).
   */
  slots: 'all' | number[];
}

/** 위탁 학생으로 미리 표시한 학생. 키는 `반-번호`. 명단·좌석배치도 비고에 '위탁'으로 나갑니다. */
export type ConsignedStudents = Record<string, true>;

/** 별도 응시자 모음. 키는 `반-번호`. */
export type SeparateExaminers = Record<string, SeparateExaminer>;

/**
 * 그 교시에 이 학생이 몇 번 별도실에서 보는지. 별도가 아니면 undefined.
 * 전체 별도와 '이 교시만' 별도를 한 곳에서 풀어 줍니다.
 */
export const separateRoomFor = (
  studentKey: string,
  slotIndex: number,
  map?: SeparateExaminers
): number | undefined => {
  const e = map?.[studentKey];
  if (!e) return undefined;
  if (e.slots === 'all') return e.room;
  return e.slots.includes(slotIndex) ? e.room : undefined;
};

export interface AttendanceRow {
  key1: string; key2: string; key3: string;
  day: DayLabel; period: PeriodLabel; examRoom: string;
  subject: string;
  grade: string; ban: string; num: number; name: string;
  classRoom: string;
  seq: number;
  seat: number | null;
  /** 몇 번 별도실에서 따로 보는지. 없으면 제 고사실에서 봅니다. */
  separateRoom?: number;
  /** 위탁 학생인지. 저장하지 않고 인쇄물이 보여 줄 때 위탁 표시를 입힙니다. */
  consigned?: boolean;
}

export interface LabelRow {
  seq: number; day: DayLabel; period: PeriodLabel; date: string; time: string;
  subject: string;
  examRoom: string; classRoom: string;
  /** 이 고사실에서 실제로 시험을 보는 인원. 손으로 옮긴 학생까지 센 수입니다. */
  stuCount: number;
  /** 그중 별도 고사실에서 보는 인원. 0이면 표시하지 않습니다. */
  separateCount: number;
}

export interface AppMeta {
  schemaVersion: 1;
  appVersion: string;
  title: string;
  sourceFileName: string | null;
  createdAt: string; updatedAt: string;
}
export type AppTheme = 'blue' | 'red' | 'green';

export interface Settings {
  maxSubjectsPerSlot: number;
  theme?: AppTheme;
  seatColumns: number;
  seatsPerColumn: number;
  labelsPerPage: number;
  showSeatOnStudentTable: boolean;
  /**
   * 봉투 표지 모양.
   *  - 'A' 과목명을 크게 (예전부터 쓰던 것)
   *  - 'B' 다섯 줄 표 — 일시·과목·고사실·응시분반·응시인원
   * 없으면 A 입니다.
   */
  labelStyle?: 'A' | 'B';
  /** 10-1 전체 시간표의 종이 크기. 게시용으로 B4 에 뽑기도 합니다. 없으면 A4. */
  gradeTablePaper?: 'A4' | 'B4';
  /**
   * 좌석배치도 모양.
   *  - 'roster' 위 반은 좌석, 아래 반은 명렬 40칸 (감독용)
   *  - 'seats'  좌석만 장 전체에 크게 (복도에 붙이는 것)
   * 없으면 'roster' 입니다.
   */
  seatMapStyle?: 'roster' | 'seats';

  seatLayoutDirection?: 'col' | 'row';
  studentTicketNotice?: string;
  /**
   * 수험표 하단 유의사항의 글자 크기. 없으면 'M'(보통).
   * 4분할과 1명 크게에서 실제 크기는 다르고, 셋의 비율만 같습니다.
   */
  studentTicketNoticeSize?: 'S' | 'M' | 'L';
  /** 분반 이름 기본 표기 — 가나다(ko)가 기본입니다. */
  banLabelStyle?: BanLabelStyle;
  /** 별도 고사장을 몇 실 운영하는지. 보통 2실이고 학교마다 다릅니다. */
  separateRoomCount?: number;
  /**
   * 별도 응시자가 별도 고사실에 종일 머무는지.
   *  - false(기본) 시험 보는 교시에만 별도실에 가고, 대기 시간에는 제 교실에 있습니다.
   *  - true        대기 시간까지 종일 별도실에 있습니다.
   * 학교 사정과 학생 상태에 따라 다르므로 고를 수 있게 둡니다.
   */
  separateRoomAllDay?: boolean;
}
export interface Stages {
  stage1: boolean;
  stage2: boolean;
  stage3: boolean;
  stage4: boolean;
  stage5: boolean;
  step1?: boolean;
  step2?: boolean;
  step3?: boolean;
  step4?: boolean;
  step5?: boolean;
  step6?: boolean;
  step7?: boolean;
  step8?: boolean;
  [key: string]: boolean | undefined;
}
export type GradeId = '1' | '2' | '3';

/** 다루는 학년. 학년 탭·자료 칸이 이 순서를 따릅니다. */
export const GRADES: GradeId[] = ['1', '2', '3'];

export const isGradeId = (v: unknown): v is GradeId => v === '1' || v === '2' || v === '3';

/** 학년마다 정해 둔 화면 색. 1학년 초록, 2학년 파랑, 3학년 빨강. */
export const gradeTheme = (g: GradeId): AppTheme => (g === '1' ? 'green' : g === '3' ? 'red' : 'blue');

/**
 * 나이스 한 줄이 몇 학년 것인지. 모르면 null.
 * 학년 칸, 과정(`2학년/`), 강의실(`1(2학년 1반)`), 네 자리 반 번호(`2101`) 순으로 봅니다.
 */
export const gradeOfRow = (r: { grade?: string; track?: string; room?: string; ban?: string }): GradeId | null => {
  // '2', '2학년' 모두 받습니다.
  const own = String(r.grade || '').trim().charAt(0);
  if (isGradeId(own)) return own;
  // 단서 종류를 차례로 봅니다. 한 단서 안에서만 학년을 견줍니다.
  const clues: Array<(g: GradeId) => boolean> = [
    g => String(r.track || '').includes(`${g}학년`),
    g => String(r.room || '').includes(`${g}학년`),
    g => new RegExp(`^${g}[0-9]{3}`).test(String(r.ban || '')),
  ];
  for (const clue of clues) {
    const hit = GRADES.find(clue);
    if (hit) return hit;
  }
  return null;
};

export interface GradeData {
  meta: AppMeta;
  settings: Settings;
  stages: Stages;
  neis: NeisRow[];
  days: ExamDay[];
  times: ExamTime[];
  rooms: ExamRoom[];
  subjectSummary: SubjectSummary[];
  subjectBans: SubjectBan[];
  evalTargets: Record<string, boolean>;
  evalSubjects: SubjectSummary[];
  compat: CompatGroup[];
  compatOverflow: boolean;
  students: Student[];
  timetable: Timetable;
  placement: PlacementGrid;
  studentPlacements?: Record<number, Record<string, string>>;
  lockedCells?: Record<number, Record<string, boolean>>;
  slotRoomCapacity?: SlotRoomCapacity;
  slotBanLabels?: SlotBanLabels;
  slotBanLabelStyle?: SlotBanLabelStyle;
  slotCapacityBasis?: SlotCapacityBasis;
  attendance: AttendanceRow[];
  separateExaminers?: SeparateExaminers;
  consignedStudents?: ConsignedStudents;
  subjectCodes: Record<string, string>;
  ui: {
    selectedTimetableSlot: SlotKey | null;
    selectedPlacementCell: { slot: number; roomId: string } | null;
    report: { day: DayLabel | null; period: PeriodLabel | null; room: string | null; ban: string | null; studentIdx: number | null; labelSelection: number[] }
  };
}

export interface AppState {
  activeGrade: GradeId;
  gradeData?: Partial<Record<GradeId, GradeData>>;
  meta: AppMeta; settings: Settings; stages: Stages;
  neis: NeisRow[];
  days: ExamDay[]; times: ExamTime[]; rooms: ExamRoom[];
  subjectSummary: SubjectSummary[]; subjectBans: SubjectBan[];
  evalTargets: Record<string, boolean>;
  evalSubjects: SubjectSummary[]; compat: CompatGroup[]; compatOverflow: boolean;
  students: Student[];
  timetable: Timetable;
  placement: PlacementGrid;
  studentPlacements?: Record<number, Record<string, string>>;
  lockedCells?: Record<number, Record<string, boolean>>;
  slotRoomCapacity?: SlotRoomCapacity;
  slotBanLabels?: SlotBanLabels;
  slotBanLabelStyle?: SlotBanLabelStyle;
  slotCapacityBasis?: SlotCapacityBasis;
  attendance: AttendanceRow[];
  separateExaminers?: SeparateExaminers;
  consignedStudents?: ConsignedStudents;
  subjectCodes: Record<string, string>;
  ui: {
    selectedTimetableSlot: SlotKey | null;
    selectedPlacementCell: { slot: number; roomId: string } | null;
    report: { day: DayLabel | null; period: PeriodLabel | null; room: string | null; ban: string | null; studentIdx: number | null; labelSelection: number[] }
  };
}
