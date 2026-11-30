import React, { useMemo, useState } from 'react';
import { ArrowLeftRight, X } from 'lucide-react';
import { ExamRoom, PlacementSlot, Student, isExtraRoom } from '../domain/types';

/**
 * 공통과목처럼 반 전체가 제 교실에서 보는 교시에만, 두 반의 고사실을 맞바꿉니다.
 * 부정행위 방지로 반을 바꿔 앉히되, 선택과목 시간은 원래 배치를 그대로 둡니다.
 *
 * 공통과목 교시: 그 교시 과목을 학년 전원이 듣는 교시.
 * 맞바꾸기 자체는 8단계의 '두 방 통째로 맞바꾸기'(swapSlotRoomOccupants)를 교시마다 부릅니다.
 */
export const isCommonSlot = (ps: PlacementSlot, students: Student[]): boolean =>
  students.length > 0 && ps.subjects.length > 0 &&
  students.every(st => ps.subjects.every(sub => st.subjects.includes(sub)));

export const SlotRoomSwapModal: React.FC<{
  rooms: ExamRoom[];
  slots: PlacementSlot[];
  students: Student[];
  /** 두 반 맞바꾸기면 [A, B], 한 칸씩 돌리기면 반 순서대로 모든 고사실 id. */
  onApply: (roomIds: string[], slotIndexes: number[], mode: 'pair' | 'rotate') => void;
  onClose: () => void;
}> = ({ rooms, slots, students, onApply, onClose }) => {
  // 정규 학급 교실만 돌립니다. 편의반처럼 학급이 아닌 방은 뺍니다.
  const classRooms = rooms.filter(r => !isExtraRoom(r) && r.roomName && !r.banName.includes('편의') && !r.roomName.includes('편의'));
  const common = useMemo(
    () => new Set(slots.filter(ps => isCommonSlot(ps, students)).map(ps => ps.index)),
    [slots, students]
  );
  const [mode, setMode] = useState<'pair' | 'rotate'>('rotate');
  const [a, setA] = useState('');
  const [b, setB] = useState('');
  const [picked, setPicked] = useState<Set<number>>(() => new Set(common));

  const toggle = (i: number) => setPicked(prev => {
    const next = new Set(prev);
    if (next.has(i)) next.delete(i); else next.add(i);
    return next;
  });
  const label = (r: ExamRoom) => `${r.banName} (${r.roomName})`;

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-[560px] max-h-[85vh] flex flex-col p-6 border border-gray-100">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
          <h3 className="text-lg font-bold text-[#005691] flex items-center gap-2"><ArrowLeftRight className="w-5 h-5" /> 반 고사실 바꾸기 (교시별)</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100" aria-label="닫기"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-[14px] text-slate-600 mb-3 leading-relaxed">
          고른 교시에만 반끼리 교실을 바꿔 시험을 봅니다(부정행위 방지). <strong>공통과목 교시</strong>(학년 전원이 보는 과목)가 미리 골라져 있습니다. 바꾼 뒤 '전체 자동배치'를 다시 누르면 원래 교실로 돌아가니, 자동배치를 마친 다음 맨 나중에 하세요.
          모든 교시를 바꾸려면 2단계의 '반 고사실 맞바꾸기'를 쓰세요. 잠근 칸은 바꾸지 않습니다.
        </p>

        <div className="grid grid-cols-2 gap-2 mb-3 text-[14.5px]">
          {([['rotate', '모든 반 한 칸씩 돌리기'], ['pair', '두 반만 맞바꾸기']] as const).map(([m, t]) => (
            <label key={m} className={`flex items-center gap-2 px-3 py-2 rounded-lg border cursor-pointer font-bold ${mode === m ? 'border-[#005691] bg-[#e6f1f8]' : 'border-gray-200'}`}>
              <input type="radio" name="swap-mode" checked={mode === m} onChange={() => setMode(m)} /> {t}
            </label>
          ))}
        </div>
        {mode === 'rotate' ? (
          <div className="mb-3 text-[13.5px] text-slate-700 bg-slate-50 rounded-lg px-3 py-2 leading-relaxed">
            {classRooms.length < 2 ? '돌릴 반이 둘 이상 있어야 합니다.' :
              classRooms.map((r, i) => `${r.banName}→${classRooms[(i + 1) % classRooms.length].roomName}`).join(', ')}
            <div className="text-slate-500 mt-0.5">모든 반이 자기 교실을 떠나 다음 반 교실에서 봅니다.</div>
          </div>
        ) : (
        <div className="flex items-center gap-2 mb-3">
          <select value={a} onChange={e => setA(e.target.value)} aria-label="첫째 반"
            className="flex-1 px-2 py-1.5 text-[15px] border border-gray-300 rounded bg-white">
            <option value="">반 선택</option>
            {classRooms.map(r => <option key={r.id} value={r.id}>{label(r)}</option>)}
          </select>
          <ArrowLeftRight className="w-4 h-4 text-slate-500 shrink-0" />
          <select value={b} onChange={e => setB(e.target.value)} aria-label="둘째 반"
            className="flex-1 px-2 py-1.5 text-[15px] border border-gray-300 rounded bg-white">
            <option value="">반 선택</option>
            {classRooms.filter(r => r.id !== a).map(r => <option key={r.id} value={r.id}>{label(r)}</option>)}
          </select>
        </div>
        )}

        <div className="flex items-center gap-1.5 mb-2 text-[13.5px]">
          <button onClick={() => setPicked(new Set(common))} className="px-2 py-1 rounded border border-gray-300 hover:bg-gray-50 font-bold">공통과목 교시만</button>
          <button onClick={() => setPicked(new Set(slots.map(s => s.index)))} className="px-2 py-1 rounded border border-gray-300 hover:bg-gray-50">모든 교시</button>
          <button onClick={() => setPicked(new Set())} className="px-2 py-1 rounded border border-gray-300 hover:bg-gray-50">선택 해제</button>
          <span className="ml-auto text-slate-500">{picked.size}개 교시</span>
        </div>
        <div className="flex-1 overflow-auto border border-gray-200 rounded-lg divide-y divide-gray-100">
          {slots.length === 0 ? (
            <div className="py-8 text-center text-gray-400">시험 교시가 없습니다. 6단계 시간표를 먼저 짜세요.</div>
          ) : slots.map(ps => (
            <label key={ps.index} className="flex items-center gap-2 px-3 py-2 cursor-pointer hover:bg-gray-50 text-[14.5px]">
              <input type="checkbox" checked={picked.has(ps.index)} onChange={() => toggle(ps.index)} />
              <span className="font-bold whitespace-nowrap">{ps.title}</span>
              <span className="text-slate-600 truncate">{ps.subjects.join(', ')}</span>
              {common.has(ps.index) && <span className="ml-auto shrink-0 text-[12px] px-1.5 py-0.5 rounded bg-amber-100 text-amber-800 font-bold">공통</span>}
            </label>
          ))}
        </div>

        <div className="mt-4 flex justify-end gap-2">
          <button onClick={onClose} className="px-4 py-2 text-[15px] text-gray-700 bg-gray-100 hover:bg-gray-200 rounded-lg">취소</button>
          <button
            disabled={picked.size === 0 || (mode === 'pair' ? (!a || !b || a === b) : classRooms.length < 2)}
            onClick={() => onApply(mode === 'pair' ? [a, b] : classRooms.map(r => r.id), slots.map(s => s.index).filter(i => picked.has(i)), mode)}
            className="px-5 py-2 text-[15px] font-bold text-white bg-[#005691] hover:bg-[#004270] rounded-lg disabled:bg-gray-300"
          >
            맞바꾸기
          </button>
        </div>
      </div>
    </div>
  );
};
