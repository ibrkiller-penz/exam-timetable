import { describe, it, expect, beforeAll } from 'vitest';

/**
 * 학년을 바꿀 때 별도·위탁 지정이 앞 학년 것으로 따라오던 것.
 * 예전에 저장된 학년 자료에는 그 칸이 없어서, 펼쳐 덮어도 앞 학년 값이 남았습니다.
 * 스토어는 브라우저 것들을 건드리므로 이 파일에서만 쓸 껍데기를 두고 불러옵니다.
 */
let useAppStore: any;

beforeAll(async () => {
  const g = globalThis as any;
  g.window = { location: { protocol: 'http:' }, addEventListener() {}, removeEventListener() {} };
  const mem = new Map<string, string>();
  g.localStorage = {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  };
  g.window.localStorage = g.localStorage;
  g.indexedDB = { open: () => ({ addEventListener() {} }), databases: async () => [] };
  g.document = { documentElement: { setAttribute() {}, classList: { add() {}, remove() {} } } };
  ({ useAppStore } = await import('../../src/store/appStore'));
});

describe('학년 전환', () => {
  it('예전 자료(칸 없음)로 넘어가도 앞 학년의 위탁·별도 지정이 따라오지 않는다', () => {
    const st = useAppStore.getState();
    const g3 = { ...st.gradeData?.['3'] };
    delete g3.consignedStudents;
    delete g3.separateExaminers;
    useAppStore.setState({
      activeGrade: '2',
      consignedStudents: { '1반-1': true },
      separateExaminers: { '1반-2': { room: 1, slots: 'all' } },
      gradeData: { ...(st.gradeData ?? {}), '3': g3 },
    });
    useAppStore.getState().switchGrade('3');
    const after = useAppStore.getState();
    expect(after.consignedStudents).toEqual({});
    expect(after.separateExaminers).toEqual({});
  });

  it('제 학년 지정은 돌아오면 그대로 있다', () => {
    useAppStore.setState({ consignedStudents: { '3반-3': true } });
    useAppStore.getState().switchGrade('2');
    expect(useAppStore.getState().consignedStudents).toEqual({ '1반-1': true });
    useAppStore.getState().switchGrade('3');
    expect(useAppStore.getState().consignedStudents).toEqual({ '3반-3': true });
  });
});

describe('1학년', () => {
  it('1학년 탭으로 넘어가면 초록 테마의 빈 1학년 작업 공간이 나온다', () => {
    useAppStore.getState().switchGrade('1');
    const st = useAppStore.getState();
    expect(st.activeGrade).toBe('1');
    expect(st.settings.theme).toBe('green');
    expect(st.meta.title).toContain('1학년');
  });

  it('통합 파일에서 1·2·3학년 줄을 각 학년으로 나눠 적재한다', async () => {
    const { splitRowsByGrade } = await import('../../src/store/appStore');
    const row = (grade: string, ban: string) => ({ grade, ban, num: 1, name: 'a', subject: '국어', room: ban, room2: ban, track: '', year: '2026', semester: '1', curriculum: '' });
    const by = splitRowsByGrade([row('1', '1반'), row('2', '1반'), row('3', '2반'), row('', '1203')]);
    expect(by['1'].length).toBe(2); // 학년 칸 '1' + 반 번호 1203
    expect(by['2'].length).toBe(1);
    expect(by['3'].length).toBe(1);
  });
});

describe('학년별 초기화', () => {
  it('다른 학년 자료는 건드리지 않고 고른 학년만 비운다', () => {
    useAppStore.getState().switchGrade('2');
    useAppStore.setState({ consignedStudents: { '2반-2': true } });
    useAppStore.getState().switchGrade('3');
    useAppStore.setState({ consignedStudents: { '3반-3': true } });

    useAppStore.getState().resetGrade('2'); // 보고 있지 않은 학년
    expect(useAppStore.getState().consignedStudents).toEqual({ '3반-3': true });
    expect(useAppStore.getState().gradeData['2'].consignedStudents).toEqual({});

    useAppStore.getState().resetGrade('3'); // 보고 있는 학년
    expect(useAppStore.getState().consignedStudents).toEqual({});
    expect(useAppStore.getState().activeGrade).toBe('3');
  });
});

describe('학년 전환·초기화 때 좌석 배정이 새지 않는다', () => {
  it('2학년 좌석 배정·고정 칸이 1학년으로 따라가지 않고, 초기화하면 비워진다', () => {
    useAppStore.getState().switchGrade('2');
    useAppStore.setState({ studentPlacements: { 1: { '1반-1': 'r1' } }, lockedCells: { 1: { r1: true } } });
    const g1 = { ...useAppStore.getState().gradeData['1'] };
    delete g1.studentPlacements; delete g1.lockedCells; // 이번 판 전에 만들어진 1학년 자료
    useAppStore.setState({ gradeData: { ...useAppStore.getState().gradeData, '1': g1 } });
    useAppStore.getState().resetGrade('1');
    useAppStore.getState().switchGrade('1');
    expect(useAppStore.getState().studentPlacements).toEqual({});
    expect(useAppStore.getState().lockedCells).toEqual({});

    useAppStore.getState().switchGrade('2');
    expect(useAppStore.getState().studentPlacements).toEqual({ 1: { '1반-1': 'r1' } });
    useAppStore.getState().resetGrade('2');
    expect(useAppStore.getState().studentPlacements).toEqual({});
    expect(useAppStore.getState().lockedCells).toEqual({});
  });
});

describe('학년 판정', () => {
  it("학년 칸이 '2학년' 이어도, 강의실보다 과정 단서를 먼저 본다", async () => {
    const { gradeOfRow } = await import('../../src/domain/types');
    expect(gradeOfRow({ grade: '2학년' })).toBe('2');
    expect(gradeOfRow({ grade: '', track: '2학년', room: '1(1학년 3반)' })).toBe('2');
    expect(gradeOfRow({ grade: '', ban: '3105' })).toBe('3');
  });
});

describe('예전 저장본(칸 없음)', () => {
  it('좌석 배정이 있는 학년에서, 칸이 없는 예전 학년 자료로 넘어가도 따라가지 않는다', () => {
    useAppStore.getState().switchGrade('2');
    useAppStore.setState({ studentPlacements: { 1: { '1반-1': 'r1' } }, lockedCells: { 1: { r1: true } } });
    const g3 = { ...useAppStore.getState().gradeData['3'] };
    delete g3.studentPlacements; delete g3.lockedCells;
    useAppStore.setState({ gradeData: { ...useAppStore.getState().gradeData, '3': g3 } });
    useAppStore.getState().switchGrade('3');
    expect(useAppStore.getState().studentPlacements).toEqual({});
    expect(useAppStore.getState().lockedCells).toEqual({});
  });

  it('칸이 빠진 파일로 되돌려도 지금 상태의 좌석 배정이 남지 않는다', async () => {
    useAppStore.setState({ studentPlacements: { 1: { '1반-1': 'r1' } }, lockedCells: { 1: { r1: true } } });
    const saved = JSON.parse(JSON.stringify(useAppStore.getState()));
    delete saved.studentPlacements; delete saved.lockedCells;
    // 저장(IndexedDB)은 이 시험 껍데기에서 끝나지 않으므로 기다리지 않습니다. 상태는 그 전에 바뀝니다.
    void useAppStore.getState().loadSavedState(saved);
    await Promise.resolve();
    expect(useAppStore.getState().studentPlacements).toEqual({});
    expect(useAppStore.getState().lockedCells).toEqual({});
  });
});

describe('반 고사실 맞바꾸기', () => {
  it('두 반의 고사실명·정원·좌석 격자만 바꾸고, 반명·인원과 id 는 그대로 둔다', () => {
    useAppStore.setState({
      stages: { ...useAppStore.getState().stages, step2: false },
      rooms: [
        { id: 'a', banName: '1반', stuCount: 25, maxClassSize: 25, roomName: '1-1', capacity: 30, cols: 6 },
        { id: 'b', banName: '2반', stuCount: 27, maxClassSize: 27, roomName: '1-2', capacity: 28 },
      ],
    });
    useAppStore.getState().swapBanRooms('a', 'b');
    const [a, b] = useAppStore.getState().rooms;
    expect([a.id, a.banName, a.stuCount, a.roomName, a.capacity, a.cols]).toEqual(['a', '1반', 25, '1-2', 28, undefined]);
    expect([b.id, b.banName, b.stuCount, b.roomName, b.capacity, b.cols]).toEqual(['b', '2반', 27, '1-1', 30, 6]);
    useAppStore.getState().swapBanRooms('a', 'b'); // 한 번 더 하면 되돌아온다
    expect(useAppStore.getState().rooms[0].roomName).toBe('1-1');
  });

  it('기초정보를 확정했으면 바꾸지 않는다', () => {
    useAppStore.setState({ stages: { ...useAppStore.getState().stages, step2: true } });
    expect(() => useAppStore.getState().swapBanRooms('a', 'b')).toThrow();
    expect(useAppStore.getState().rooms[0].roomName).toBe('1-1');
  });
});

describe('교시별 반 고사실 돌리기', () => {
  it('첫 방과 나머지를 차례로 맞바꾸면 모든 반이 다음 반 교실로 간다 (다른 교시는 그대로)', () => {
    useAppStore.setState({
      stages: { ...useAppStore.getState().stages, stage4: false },
      lockedCells: {},
      placement: { 1: { r1: '국어-1반', r2: '국어-2반', r3: '국어-3반' }, 2: { r1: '물리-1반' } },
      studentPlacements: { 1: { '1반-1': 'r1', '2반-1': 'r2', '3반-1': 'r3' }, 2: { '1반-1': 'r1' } },
    });
    const ids = ['r1', 'r2', 'r3'];
    for (let k = 1; k < ids.length; k++) useAppStore.getState().swapSlotRoomOccupants(1, ids[0], ids[k]);
    const st = useAppStore.getState();
    expect(st.studentPlacements[1]).toEqual({ '1반-1': 'r2', '2반-1': 'r3', '3반-1': 'r1' });
    expect(st.placement[1]).toEqual({ r1: '국어-3반', r2: '국어-1반', r3: '국어-2반' });
    expect(st.studentPlacements[2]).toEqual({ '1반-1': 'r1' });
  });
});

describe('맞바꾸기 세부', () => {
  it('학생 자리를 아직 정하지 않은 교시는 빈 자리표를 만들지 않고, 손으로 적은 분반 이름은 칸을 따라간다', () => {
    useAppStore.setState({
      stages: { ...useAppStore.getState().stages, stage4: false },
      lockedCells: {},
      placement: { 3: { r1: '국어-1반', r2: '국어-2반' } },
      studentPlacements: {},
      slotBanLabels: { 3: { r1: '가' } },
    });
    useAppStore.getState().swapSlotRoomOccupants(3, 'r1', 'r2');
    const st = useAppStore.getState();
    expect(st.studentPlacements[3]).toBeUndefined();
    expect(st.slotBanLabels[3]).toEqual({ r2: '가' });
  });
});
