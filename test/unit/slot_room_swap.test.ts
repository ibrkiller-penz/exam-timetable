import { describe, it, expect } from 'vitest';
import { isCommonSlot } from '../../src/components/SlotRoomSwapModal';
import { seatSlot } from '../../src/domain/seatSlot';
import { subjectBanEntries } from '../../src/domain/placement';

const ps = (subjects: string[], takers = 0, nonTakers = 0) =>
  ({ index: 1, day: 1, period: 1, title: '1일차 1교시', subjects, banCounts: [], banCountTotal: 0, takers, nonTakers }) as any;
const students = (ban: string, n: number, subjects: string[]) =>
  Array.from({ length: n }, (_, i) => ({ grade: '1', ban, num: i + 1, name: '', subjects }));

/** 교시별 반 고사실 바꾸기: 공통과목 교시(그 교시 과목을 학년 전원이 듣는 교시)를 골라 둔다. */
describe('공통과목 교시', () => {
  const all = [...students('1반', 3, ['공통국어', '물리학']), ...students('2반', 3, ['공통국어'])];

  it('전원이 듣는 과목만 있으면 공통', () => {
    expect(isCommonSlot(ps(['공통국어']), all)).toBe(true);
  });
  it('듣지 않는 학생이 있는 과목이 섞이면 공통 아님', () => {
    expect(isCommonSlot(ps(['공통국어', '물리학']), all)).toBe(false);
    expect(isCommonSlot(ps(['물리학']), all)).toBe(false);
  });
  it('과목이 없거나 학생이 없으면 공통 아님', () => {
    expect(isCommonSlot(ps([]), all)).toBe(false);
    expect(isCommonSlot(ps(['공통국어']), [])).toBe(false);
  });
});

describe('고사실명이 반명과 같은 학교에서 반끼리 교실을 맞바꾼 뒤', () => {
  // 방 a: 1반의 방인데 고사실명은 '2반', 방 b: 2반의 방인데 고사실명은 '1반' (2단계에서 맞바꿈)
  const room = (id: string, name: string, ban: string) =>
    ({ id, banName: ban, stuCount: 20, maxClassSize: 20, roomName: name, capacity: 30 }) as any;
  const rooms = [room('a', '2반', '1반'), room('b', '1반', '2반'), room('c', '3반', '3반')];

  it('대기 교시에 한 반이 두 교실로 갈라지지 않는다 (반명으로 제 교실을 찾는다)', () => {
    const all = [...students('1반', 20, ['x']), ...students('2반', 20, ['x']), ...students('3반', 20, ['x'])];
    const res = seatSlot({ ps: ps(['국어'], 0, 60), rooms, entries: subjectBanEntries([]), students: all, capacityOf: (r: any) => r.capacity });
    const roomsOf = (ban: string) => new Set(all.filter(s => s.ban === ban).map(s => res.placements[`${s.ban}-${s.num}`]));
    expect([...roomsOf('1반')]).toEqual(['a']);
    expect([...roomsOf('2반')]).toEqual(['b']);
  });
});
