import { describe, it, expect } from 'vitest';
import { isCommonSlot } from '../../src/components/SlotRoomSwapModal';

/** 교시별 반 고사실 맞바꾸기: 공통과목 교시(학년 전원이 보는 과목만 있는 교시)를 골라 둔다. */
describe('공통과목 교시', () => {
  const summary = [
    { subject: '공통국어', banCount: 8, stuCount: 200 },
    { subject: '물리학', banCount: 3, stuCount: 80 },
  ];
  const ps = (subjects: string[]) => ({ index: 1, day: 1, period: 1, title: '1일차 1교시', subjects, banCounts: [], banCountTotal: 0, takers: 0, nonTakers: 0 }) as any;

  it('전원이 보는 과목만 있으면 공통', () => {
    expect(isCommonSlot(ps(['공통국어']), summary, 200)).toBe(true);
  });
  it('선택과목이 하나라도 섞이면 공통 아님', () => {
    expect(isCommonSlot(ps(['공통국어', '물리학']), summary, 200)).toBe(false);
    expect(isCommonSlot(ps(['물리학']), summary, 200)).toBe(false);
  });
  it('과목이 없거나 학생이 없으면 공통 아님', () => {
    expect(isCommonSlot(ps([]), summary, 200)).toBe(false);
    expect(isCommonSlot(ps(['공통국어']), summary, 0)).toBe(false);
  });
});
