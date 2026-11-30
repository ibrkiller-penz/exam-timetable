/**
 * 한 교시를 백지에서 통째로 짭니다 — 어느 방을 쓸지, 누가 어디 앉을지.
 *
 * 왜 하나로 짜나.
 *   예전에는 둘로 나뉘어 있었습니다. 7. 고사장 배치가 분반을 방에 넣고,
 *   8. 학생 배치가 그 안에서 학생을 나눴습니다. 그런데 방을 고르는 쪽이
 *   정원을 보지 않아, 30명 분반이 24석 방에 들어가고 뒤에서 학생이 넘쳤습니다.
 *   넘친 것을 뒤늦게 옮기는 뒷수습이 붙고, 그 뒷수습이 또 막히고, 결국
 *   사람이 손으로 맞춰야 했습니다.
 *
 *   방을 고르는 일과 학생을 앉히는 일은 같은 문제입니다. 한 번에 풉니다.
 *
 * 정원을 넘기는 일에 대하여.
 *   자리가 모자라면 넘깁니다. 안 넘기고 미배치로 두면 그 학생을 담당자가
 *   손으로 앉혀야 합니다. 자동배치의 목적은 손댈 일을 없애는 것이 아니라
 *   줄이는 것이므로, 아무도 자리를 잃지 않게 하고 대신 **넘기는 인원을
 *   가장 적게, 그리고 여러 방에 고르게** 흩습니다. 한 방에 몰아 넣으면
 *   그 방만 의자를 여섯 개 더 놓아야 하지만, 세 방에 두 개씩이면 훨씬 낫습니다.
 *
 * 무엇을 지키나 (앞에 있을수록 먼저).
 *   1. 아무도 자리를 잃지 않는다.
 *   2. 정원 초과를 가장 적게, 고르게.
 *   3. 분반을 통째로 한 방에 — 명단과 편성현황이 그대로 맞습니다.
 *   4. 제 반 교실에 — 학생이 덜 움직입니다.
 *   5. 실마다 인원을 고르게.
 *
 *   3과 5는 서로 어긋납니다. 분반을 지키면 실마다 인원이 들쭉날쭉하고,
 *   고르게 나누면 분반이 섞입니다. 어느 쪽을 택할지는 담당자가 고릅니다.
 */

import {
  CellValue, ExamRoom, NeisRow, PlacementSlot, Student, SubjectBanEntry, SubjectBanKey,
  isExtraRoom, isWaitCell,
} from './types';
import { membersOfBan } from './autoPlace';

export type SeatMode = 'ban' | 'student_id';

/** 정원을 넘긴 방 하나. */
export interface OverRoom {
  roomId: string;
  room: string;
  capacity: number;
  seated: number;
  over: number;
}

/** 정원이 넘쳐 옆 고사실로 옮긴 학생 하나. */
export interface MovedStudent {
  ban: string;
  num: number;
  /** 원래 이 학생의 분반이 앉은 방 */
  from: string;
  /** 옮겨 간 방 */
  to: string;
  /** 이 학생이 속한 분반 칸 */
  cell: string;
}

export interface SeatSlotResult {
  /** 이 교시의 칸. roomId -> 값 */
  row: Record<string, CellValue>;
  /** 학생 자리. `${ban}-${num}` -> roomId */
  placements: Record<string, string>;
  /** 정원이 넘쳐 옆 방으로 옮긴 학생들. 채점 명단은 분반 그대로입니다. */
  moved: MovedStudent[];
  /** 정원을 넘긴 방들. 여기가 의자를 더 놓아야 할 곳입니다. */
  over: OverRoom[];
  /** 넘긴 인원 합계 */
  overTotal: number;
  /** 쓸 방이 아예 없어 앉히지 못한 학생. 보통 0명입니다. */
  unseated: Student[];
  notes: string[];
  ok: boolean;
}

interface Room {
  id: string;
  name: string;
  banName: string;
  /** 별도실(세미나실·넘나들 등). 정규 교실이 모자랄 때만 엽니다. */
  extra: boolean;
  capFor: (cell: CellValue) => number;
}

export function seatSlot(args: {
  ps: PlacementSlot;
  rooms: ExamRoom[];
  entries: Map<SubjectBanKey, SubjectBanEntry>;
  students: Student[];
  neis?: NeisRow[];
  mode?: SeatMode;
  /** 이 방에 이 칸을 넣으면 몇 석인가. 교시별 정원 조정까지 반영된 값입니다. */
  capacityOf: (room: ExamRoom, cell: CellValue) => number;
  /** 이 교시에 쓰지 않는 방(배치금지). */
  forbidden?: Record<string, boolean>;
  /**
   * 이 줄을 그대로 두고 학생만 다시 앉힙니다(교시별 ↻).
   *
   * 고사실 구성은 담당자가 손으로 맞춰 둔 것이라, 학생을 다시 나누자고
   * 방까지 새로 짜면 그 손질이 사라집니다. 줄을 주면 방은 건드리지 않습니다.
   */
  keepRow?: Record<string, CellValue>;
  /**
   * 자물쇠를 채워 둔 칸. 방ID -> 그 칸 값.
   *
   * 담당자가 일부러 잠가 둔 것이므로 자동배치가 건드리지 않습니다.
   * 잠근 방은 칸도 학생도 그대로 두고, 나머지 방만 새로 짭니다.
   */
  lockedRow?: Record<string, CellValue>;
}): SeatSlotResult {
  const { ps, entries, students, neis, capacityOf } = args;
  const mode: SeatMode = args.mode ?? 'ban';
  const notes: string[] = [];
  const keyOf = (st: Student) => `${st.ban}-${st.num}`;
  const byNum = (a: Student, b: Student) =>
    a.ban !== b.ban ? a.ban.localeCompare(b.ban, 'ko', { numeric: true }) : a.num - b.num;

  const usable: Room[] = args.rooms
    .filter(r => r.roomName !== '' && r.roomName !== '0' && !args.forbidden?.[r.id])
    .map(r => ({
      id: r.id, name: r.roomName, banName: r.banName, extra: isExtraRoom(r),
      capFor: (cell: CellValue) => capacityOf(r, cell),
    }));

  const takes = (st: Student) => st.subjects.some(sub => ps.subjects.includes(sub));
  const nonTakers = students.filter(st => !takes(st));

  /** 과목별 분반과 실제 소속 학생. 명목 인원이 아니라 진짜 명단으로 셉니다. */
  const bansBySubject = new Map<string, { cell: string; members: Student[] }[]>();
  for (const e of entries.values()) {
    if (!ps.subjects.includes(e.subject)) continue;
    const members = membersOfBan(e, entries, students, neis);
    if (members.length === 0) continue; // 0명 분반은 방을 차지할 이유가 없습니다.
    bansBySubject.set(e.subject, [...(bansBySubject.get(e.subject) ?? []), { cell: e.key, members }]);
  }

  const row: Record<string, CellValue> = {};
  const placements: Record<string, string> = {};
  const unseated: Student[] = [];
  const moved: MovedStudent[] = [];
  const seatedIn = new Map<string, number>();   // roomId -> 앉은 수
  const capOfRoom = new Map<string, number>();  // roomId -> 정원
  const taken = new Set<string>();

  const sum = (list: { members: Student[] }[]) => list.reduce((a, b) => a + b.members.length, 0);
  const headroom = (id: string) => (capOfRoom.get(id) ?? 0) - (seatedIn.get(id) ?? 0);
  const put = (st: Student, id: string) => {
    /*
     * 이미 자리를 받은 학생은 건너뜁니다.
     *
     * 한 학생이 두 분반에 들어 있으면(자료가 어긋났거나 한 교시에 두 과목)
     * 나중 과목이 앞 과목을 덮어쓰고, 앉은 수는 두 번 세어집니다. 그러면
     * 앞 과목 방은 칸만 적힌 채 비고 정원 판단도 틀어집니다.
     */
    if (placements[keyOf(st)]) return;
    placements[keyOf(st)] = id;
    seatedIn.set(id, (seatedIn.get(id) ?? 0) + 1);
  };

  /**
   * 이 학생을 어느 방에 넣을까.
   * 자리가 남은 방이 있으면 그중 제 반 교실, 없으면 가장 여유 있는 방.
   * 다 찼으면 **가장 덜 넘친 방**에 넣습니다. 그래야 초과가 한곳에 안 몰립니다.
   */
  const bestRoom = (st: Student, cands: Room[]) => {
    if (cands.length === 0) return null;
    const open = cands.filter(r => headroom(r.id) > 0);
    if (open.length > 0) {
      // 자리가 남아 있을 때만 제 반 교실을 봅니다. 그래야 덜 움직입니다.
      const home = homeOf(open, st.ban);
      return home ?? [...open].sort((a, b) => headroom(b.id) - headroom(a.id) || a.id.localeCompare(b.id))[0];
    }
    /*
     * 모든 방이 찼습니다. 여기서도 제 반 교실을 고집하면 그 방에만 넘친
     * 인원이 쌓입니다(한 방에 20명 초과). 가장 덜 넘친 방으로 보내
     * 초과를 얇게 폅니다.
     */
    return [...cands].sort((a, b) => headroom(b.id) - headroom(a.id) || a.id.localeCompare(b.id))[0];
  };

  /*
   * 잠근 칸부터 자리를 잡습니다. 그래야 나머지가 남은 방만 두고 짭니다.
   * 이미 앉은 분반은 아래 과목 루프에서 빼므로 두 번 앉지 않습니다.
   */
  const lockedBans = new Set<string>();
  if (!args.keepRow) seatLocked();

  /*
   * 줄을 받았으면 방은 손대지 않습니다. 칸에 적힌 대로 학생만 다시 앉힙니다.
   * 아래 과목 루프는 건너뜁니다.
   */
  const keeping = !!args.keepRow;
  if (args.keepRow) reseatKept(args.keepRow);

  // ── 과목마다 방을 잡습니다. 사람이 많은 과목부터. ───────────────────
  //    적은 과목이 큰 방을 먼저 차지하면 큰 과목이 갈 곳을 잃습니다.
  const subjectOrder = keeping ? [] : [...bansBySubject.entries()].sort((a, b) => sum(b[1]) - sum(a[1]));
  for (const [subject, bans] of subjectOrder) {
    const free = () => usable.filter(r => !taken.has(r.id));

    const bansLeft = bans.filter(b => !lockedBans.has(b.cell));
    if (bansLeft.length === 0) continue;   // 이 과목은 잠근 칸으로 다 앉았습니다.
    const need = sum(bansLeft);

    if (mode === 'ban') {
      /*
       * 분반은 넘치더라도 통째로 지킵니다.
       *
       * 채점과 점수 입력이 분반 단위라, 한 분반이 두 방으로 갈라지면 교사가
       * 방을 오가며 맞춰야 합니다. 29명을 28석 방에 넣어 의자 하나를 더 놓는
       * 편이, 분반을 쪼개는 것보다 훨씬 낫습니다.
       *
       * 방은 정규 교실부터 씁니다. 별도실(세미나실·넘나들)은 정규 교실이
       * 모자랄 때만 엽니다 — 학생이 제 교실에 남고, 여는 방도 적어집니다.
       *
       * 짝짓기는 큰 분반 ↔ 큰 방. 이 순서가 넘치는 인원의 합을 가장 작게
       * 만듭니다(둘 다 내림차순으로 맞추면 Σmax(0, 인원-정원)이 최소).
       */
      const order = [...bansLeft].sort((x, y) => y.members.length - x.members.length);
      const pool = free();
      const regular = pool.filter(r => !r.extra);
      const extra = pool.filter(r => r.extra);
      const byCap = (list: Room[], cell: string) =>
        [...list].sort((x, y) => y.capFor(cell) - x.capFor(cell) || x.id.localeCompare(y.id));
      // 정규 교실을 먼저 늘어놓고, 모자란 만큼만 별도실을 잇습니다.
      const lineup = [...byCap(regular, order[0].cell), ...byCap(extra, order[0].cell)]
        .slice(0, order.length);

      /*
       * 짝을 둘씩 바꿔 보며 다듬습니다.
       *
       * 크기 순서로만 짝지으면 두 가지가 어긋납니다. 하나는 정원이 방마다
       * 칸에 따라 달라질 수 있다는 것이고(제 교실에 제 학급이 앉는 교시),
       * 다른 하나는 정원이 같은 방이 여럿일 때 어느 쪽에 갈지가 우연히
       * 정해져 3반 아이들이 5반 교실에 앉는다는 것입니다.
       *
       * 그래서 두 자리를 바꿔 보아 **넘치는 인원이 줄면** 바꿉니다. 넘치는
       * 인원이 같으면 **제 교실에 앉는 학생이 많아지는 쪽**으로 바꿉니다.
       * 바꿀 때마다 반드시 나아지므로 곧 멈춥니다.
       */
      const overOf = (b: { cell: string; members: Student[] }, r: Room) =>
        Math.max(0, b.members.length - r.capFor(b.cell));
      for (let round = 0; round < order.length * order.length; round++) {
        let swapped = false;
        for (let i = 0; i < order.length && !swapped; i++) {
          for (let j = i + 1; j < order.length; j++) {
            const now = overOf(order[i], lineup[i]) + overOf(order[j], lineup[j]);
            const alt = overOf(order[j], lineup[i]) + overOf(order[i], lineup[j]);
            const nowHome = homeScore(lineup[i], order[i].members) + homeScore(lineup[j], order[j].members);
            const altHome = homeScore(lineup[i], order[j].members) + homeScore(lineup[j], order[i].members);
            if (alt < now || (alt === now && altHome > nowHome)) {
              const t = order[i]; order[i] = order[j]; order[j] = t;
              swapped = true;
              break;
            }
          }
        }
        if (!swapped) break;
      }

      /*
       * 고른 방을 다 합쳐도 자리가 모자라면 큰 방으로 바꿔 끼웁니다.
       *
       * 정규 교실을 먼저 쓰는 것은 학생이 제 교실에 남기 때문입니다. 그래서
       * 자리가 조금 모자란 정도면 방을 바꾸지 않고 넘친 한둘만 옆 방으로
       * 보냅니다(아래 spillOverflow). 한국사처럼 좌석 합이 넉넉한 교시가 그렇습니다.
       *
       * 하지만 고른 방의 좌석을 다 합쳐도 응시자가 앉을 수 없으면 옮길 곳이
       * 아예 없습니다. 그때만 큰 방(세미나실 같은)을 끌어옵니다.
       * 자리가 넉넉하면 이 줄은 아무 일도 하지 않습니다.
       */
      const seatsOfLineup = () =>
        order.reduce((a, b, i) => a + lineup[i].capFor(b.cell), 0);
      const spare = pool.filter(r => !lineup.includes(r));
      for (let round = 0; round < order.length * 2 && seatsOfLineup() < need; round++) {
        let changed = false;
        for (let i = 0; i < order.length && !changed; i++) {
          if (overOf(order[i], lineup[i]) === 0) continue;
          let best = -1, bestOver = overOf(order[i], lineup[i]);
          for (let u = 0; u < spare.length; u++) {
            const alt = overOf(order[i], spare[u]);
            if (alt < bestOver) { bestOver = alt; best = u; }
          }
          if (best >= 0) {
            const out = lineup[i];
            lineup[i] = spare[best];
            spare[best] = out;
            changed = true;
          }
        }
        if (!changed) break;
      }

      if (lineup.length >= order.length) {
        const seats = order.map((b, i) => {
          const r = lineup[i];
          row[r.id] = b.cell;
          taken.add(r.id);
          capOfRoom.set(r.id, r.capFor(b.cell));
          for (const st of b.members) put(st, r.id);
          return { r, cell: b.cell };
        });

        /*
         * 넘친 인원만 옆 고사실로 보냅니다.
         *
         * 분반을 통째로 앉히면 큰 분반이 한두 명씩 정원을 넘깁니다. 그 방에
         * 의자를 더 놓는 것보다, 넘친 한둘을 자리가 남은 옆 방으로 보내는 편이
         * 낫습니다. 분반은 그대로 남고 채점 명단도 그대로입니다.
         *
         * 옮기는 학생은 학번이 뒤인 쪽부터입니다. 분반 명단이 앞에서부터
         * 끊기지 않고 이어지므로, 누가 옮겨 갔는지 찾기 쉽습니다.
         */
        const movedHere = spillOverflow(seats);
        moved.push(...movedHere);

        const short = seats
          .map(s => ({ s, over: -headroom(s.r.id) }))
          .filter(x => x.over > 0);
        notes.push(
          `[${subject}] 분반 ${bansLeft.length}개를 통째로 앉혔습니다 (응시 ${need}명)` +
          (movedHere.length === 0
            ? '.'
            : ` — 정원이 넘쳐 ${movedHere.length}명을 옆 고사실로 옮겼습니다 (` +
              movedHere.map(m => `${m.ban} ${m.num}번 → ${m.to}`).join(', ') +
              `). 채점 명단은 분반 그대로입니다.`) +
          (short.length === 0
            ? ''
            : ` 그래도 ${short.map(x => `${x.s.r.name}에 ${x.over}명`).join(', ')} 넘칩니다. ` +
              `의자를 더 놓거나, 이 교시에 고사실을 하나 더 여는 편이 낫습니다.`) +
          // 한둘이면 옮기는 편이 낫지만, 여럿이면 고사실을 하나 더 여는 편이 낫습니다.
          (movedHere.length >= 3
            ? ` 옮긴 인원이 적지 않습니다. 이 교시에 고사실을 하나 더 열면 분반을 그대로 둘 수 있습니다.`
            : '')
        );
        continue;
      }
      notes.push(
        `[${subject}] 분반이 ${bansLeft.length}개인데 쓸 방이 ${lineup.length}곳뿐이라, ` +
        `같은 과목끼리 나눠 앉힙니다.`
      );
    }

    // ── 좌석 합계로 앉히기. 분반을 섞되 초과를 최소로 흩습니다. ────────
    const probe = `${subject}-1실`;
    /*
     * 정규 교실을 먼저 씁니다. 별도실은 정규 교실이 모자랄 때만입니다.
     *
     * 예전에는 좌석 수만 보고 골라서, 서른 석 세미나실이 스물아홉 석 교실보다
     * 앞섰습니다. 학번순을 고르면 멀쩡한 교실을 두고 시험을 별도실에서 보게
     * 됩니다. 분반대로 쪽은 이미 정규 교실을 먼저 쓰고 있었습니다.
     */
    const pool = free().sort((a, b) =>
      (a.extra ? 1 : 0) - (b.extra ? 1 : 0) ||
      b.capFor(probe) - a.capFor(probe) ||
      a.id.localeCompare(b.id));
    const picked: Room[] = [];
    let have = 0;
    for (const r of pool) {
      if (have >= need) break;
      picked.push(r);
      have += r.capFor(probe);
    }
    // 그래도 모자라면 남은 방을 전부 씁니다. 넓게 흩어야 초과가 얇아집니다.
    if (have < need) {
      for (const r of pool) if (!picked.includes(r)) { picked.push(r); have += r.capFor(probe); }
    }
    if (picked.length === 0) continue;   // 자리를 못 받은 학생은 아래에서 한 번에 셉니다.

    picked.forEach((r, i) => {
      const cell = `${subject}-${i + 1}실`;
      row[r.id] = cell;
      taken.add(r.id);
      capOfRoom.set(r.id, r.capFor(cell));
    });
    for (const st of bansLeft.flatMap(b => b.members).sort(byNum)) put(st, bestRoom(st, picked)!.id);

    if (have < need) {
      notes.push(
        `[${subject}] 좌석이 ${need - have}석 모자라 ${picked.length}실에 나눠 넘겨 앉힙니다 ` +
        `(응시 ${need}명 / 좌석 ${have}석).`
      );
    }
  }

  /*
   * 응시자인데 자리를 못 받은 사람이 있으면 반드시 알립니다.
   *
   * 과목은 듣는데 편성현황 분반 명단에 없는 학생이 그렇습니다. 예전에는
   * 이런 학생이 조용히 빠지고도 '모두 자리를 받았습니다'라고 나왔습니다.
   */
  if (!keeping) {
    for (const st of students) {
      if (takes(st) && !placements[keyOf(st)]) unseated.push(st);
    }
  }

  // ── 남은 방이 대기실. 제 반 교실 먼저, 초과는 고르게. ───────────────
  const waitRooms = keeping
    ? usable.filter(r => taken.has(r.id) && isWaitCell(row[r.id]))
    : usable.filter(r => !taken.has(r.id) || isWaitCell(row[r.id]));
  if (!keeping) for (const r of waitRooms) if (!taken.has(r.id)) capOfRoom.set(r.id, r.capFor('대기'));
  if (waitRooms.length === 0 && nonTakers.length > 0) {
    unseated.push(...nonTakers);
  } else {
    seatWaiting(waitRooms);
  }
  for (const r of waitRooms) {
    const n = seatedIn.get(r.id) ?? 0;
    if (n > 0) row[r.id] = r.banName ? `대기${r.banName.replace('반', '')}반 - ${n}명` : `대기 - ${n}명`;
  }

  for (const [id, on] of Object.entries(args.forbidden ?? {})) if (on) row[id] = '배치금지';

  // ── 넘긴 곳을 모읍니다. 여기가 의자를 더 놓을 자리입니다. ───────────
  const over: OverRoom[] = [];
  for (const r of usable) {
    const seated = seatedIn.get(r.id) ?? 0;
    const capacity = capOfRoom.get(r.id) ?? 0;
    if (seated > capacity) over.push({ roomId: r.id, room: r.name, capacity, seated, over: seated - capacity });
  }
  const overTotal = over.reduce((a, b) => a + b.over, 0);
  if (overTotal > 0) {
    notes.push(
      `정원을 모두 ${overTotal}명 넘겼습니다 — ` +
      over.map(o => `${o.room} ${o.seated}/${o.capacity}석(+${o.over})`).join(', ') +
      `. 그 방에 의자를 더 놓거나, 이 교시에 고사실을 더 열면 됩니다.`
    );
  }
  if (unseated.length > 0) {
    const who = unseated.slice(0, 3).map(st => `${st.ban} ${st.num}번`).join(', ');
    const more = unseated.length > 3 ? ` 외 ${unseated.length - 3}명` : '';
    notes.push(
      `${unseated.length}명이 자리를 받지 못했습니다 (${who}${more}). ` +
      `편성현황 분반 명단에 없거나, 이 교시에 쓸 고사실이 모자랍니다.`
    );
  }

  // 칸만 적히고 사람이 없는 시험실. 칸 이름과 명단이 어긋났다는 뜻입니다.
  const emptyExam = usable
    .filter(r => row[r.id] && !isWaitCell(row[r.id]) && row[r.id] !== '배치금지')
    .filter(r => (seatedIn.get(r.id) ?? 0) === 0);
  if (emptyExam.length > 0) {
    notes.push(
      `사람이 없는 시험실이 ${emptyExam.length}곳 있습니다 — ` +
      emptyExam.map(r => `${r.name}(${row[r.id]})`).join(', ') +
      `. 칸 이름과 명단이 맞는지 보세요.`
    );
  }
  if (overTotal === 0 && unseated.length === 0) {
    notes.unshift('모두 자리를 받았고 정원을 넘긴 고사실도 없습니다.');
  }

  return { row, placements, moved, over, overTotal, unseated, notes, ok: unseated.length === 0 && overTotal === 0 };

  /**
   * 자습(미응시) 학생을 앉힙니다.
   *
   * 두 가지를 지킵니다.
   *  1. 제 반 교실이 시험실로 안 쓰이면 거기 그대로 둡니다. 아이들이 움직이지
   *     않고, 담임이 어디 있는지 압니다.
   *  2. 제 반 교실이 시험실이 된 아이들은 **이미 연 대기실의 빈자리**로 넣습니다.
   *     새 교실을 열지 않습니다.
   *
   * 예전에는 남는 방을 전부 대기실로 열고 인원을 고르게 흩었습니다. 그래서
   * 스물다섯 석 교실 여섯 곳에 열댓 명씩 앉고, 쓸 일 없는 세미나실까지
   * 열렸습니다. 감독할 선생님만 늘어납니다.
   *
   * 빈자리가 모자랄 때만 방을 더 엽니다. 그때도 큰 정규 교실부터 열어
   * 여는 방 수를 가장 적게 합니다. 별도실은 마지막입니다.
   */
  function seatWaiting(pool: Room[]) {
    const rest: Student[] = [];

    // ① 제 반 교실이 대기실로 남아 있으면 거기로.
    for (const st of [...nonTakers].sort(byNum)) {
      const home = homeOf(pool, st.ban);
      if (home && headroom(home.id) > 0) put(st, home.id);
      else rest.push(st);
    }

    /** 이미 사람이 들어간 방. 여기 빈자리부터 씁니다. */
    const opened = () => pool.filter(r => (seatedIn.get(r.id) ?? 0) > 0);

    for (let i = 0; i < rest.length; i++) {
      const st = rest[i];
      // ② 연 방 가운데 빈자리가 가장 적게 남은 곳(꽉 채우는 쪽)으로.
      const fit = opened()
        .filter(r => headroom(r.id) > 0)
        .sort((a, b) => headroom(a.id) - headroom(b.id) || a.id.localeCompare(b.id))[0];
      if (fit) { put(st, fit.id); continue; }

      /*
       * ③ 빈자리가 없으면 방을 하나 엽니다.
       *
       * 아직 앉힐 사람이 몇 명인지 세어, 그만큼 담을 수 있는 방 가운데
       * **가장 작은 것**을 고릅니다. 큰 것부터 열면 한 명 때문에 마흔 석짜리
       * 세미나실이 열립니다. 정규 교실을 별도실보다 먼저 봅니다.
       */
      const 남은수 = rest.length - i;
      const 빈방 = pool.filter(r => (seatedIn.get(r.id) ?? 0) === 0 && r.capFor('대기') > 0);
      const 급 = (r: Room) => (r.extra ? 1 : 0);
      const 담는방 = 빈방.filter(r => r.capFor('대기') >= 남은수)
        .sort((a, b) => 급(a) - 급(b) || a.capFor('대기') - b.capFor('대기') || a.id.localeCompare(b.id))[0];
      const 큰방 = [...빈방].sort((a, b) => 급(a) - 급(b) || b.capFor('대기') - a.capFor('대기') || a.id.localeCompare(b.id))[0];
      const fresh = 담는방 ?? 큰방;
      if (fresh) { put(st, fresh.id); continue; }

      // ④ 더 열 방이 없으면 가장 덜 넘친 방에 넣습니다. 자리를 잃지는 않습니다.
      const least = [...pool].sort((a, b) => headroom(b.id) - headroom(a.id) || a.id.localeCompare(b.id))[0];
      if (least) put(st, least.id); else unseated.push(st);
    }
  }

  /**
   * 정원을 넘긴 방에서 넘친 만큼만 빼내어, 자리가 남은 같은 과목 방으로 보냅니다.
   *
   * 같은 과목 방으로만 보냅니다. 다른 과목 방에 앉히면 시험지와 시작 시각이
   * 달라 한 교실에서 두 시험을 치르게 됩니다.
   * 보낼 곳이 없으면 그대로 둡니다 — 고사실을 더 열지 말지는 담당자가 정합니다.
   */
  function spillOverflow(seats: { r: Room; cell: CellValue }[]): MovedStudent[] {
    const out: MovedStudent[] = [];
    // 한 번 돌 때마다 넘친 인원이 하나 줄어드므로 반드시 멈춥니다.
    for (let guard = 0; guard < 10000; guard++) {
      const full = seats.filter(s => headroom(s.r.id) < 0)
        .sort((a, b) => headroom(a.r.id) - headroom(b.r.id));
      if (full.length === 0) break;
      const src = full[0];
      const dst = seats
        .filter(s => s.r.id !== src.r.id && headroom(s.r.id) > 0)
        .sort((a, b) => headroom(b.r.id) - headroom(a.r.id) || a.r.id.localeCompare(b.r.id))[0];
      if (!dst) break;

      const here = students
        .filter(st => placements[keyOf(st)] === src.r.id)
        .sort(byNum);
      const st = here[here.length - 1];
      if (!st) break;

      placements[keyOf(st)] = dst.r.id;
      seatedIn.set(src.r.id, (seatedIn.get(src.r.id) ?? 0) - 1);
      seatedIn.set(dst.r.id, (seatedIn.get(dst.r.id) ?? 0) + 1);
      out.push({ ban: st.ban, num: st.num, from: src.r.name, to: dst.r.name, cell: String(src.cell) });
    }
    return out;
  }

  /**
   * 잠근 칸을 그대로 되살립니다.
   *
   * 칸에 분반이 적혀 있으면 그 분반 명단을 그 방에 앉히고, 그 분반은
   * 아래 자동배치에서 뺍니다. 대기 칸이면 방만 잡아 두고 사람은 뒤에서 채웁니다.
   */
  function seatLocked() {
    const locked = args.lockedRow;
    if (!locked) return;
    for (const r of usable) {
      const cell = locked[r.id];
      if (!cell || cell === '배치금지') continue;
      row[r.id] = cell;
      taken.add(r.id);
      capOfRoom.set(r.id, r.capFor(cell));
      if (isWaitCell(cell)) continue;
      const e = entries.get(String(cell) as SubjectBanKey);
      if (!e || !ps.subjects.includes(e.subject)) continue;
      lockedBans.add(String(cell));
      for (const st of membersOfBan(e, entries, students, neis)) {
        if (placements[keyOf(st)]) continue;
        put(st, r.id);
      }
    }
  }

  function homeScore(r: Room, members: Student[]) {
    // 반명으로만 셉니다. 고사실명이 반명과 같은 학교에서 반끼리 교실을 맞바꾸면
    // 고사실명으로도 세었을 때 두 방이 한 반의 집이 되어 버립니다.
    return members.filter(st => r.banName ? r.banName === st.ban : r.name === st.ban).length;
  }

  /**
   * 고사실은 그대로, 학생만 다시 앉힙니다.
   *
   * 칸에 분반 이름이 적혀 있으면 그 분반 학생을 그 방에 넣습니다 — 칸과 명단이
   * 어긋나면 편성현황이 거짓말을 하게 되므로, 여기서는 배치 방식을 따지지 않고
   * 적힌 대로 따릅니다. 분반이 아닌 칸(`수학(4)-1실`)만 학번순으로 나눕니다.
   */
  function reseatKept(keep: Record<string, CellValue>) {
    const cellOf = new Map<string, CellValue>();
    // 칸은 하나도 바꾸지 않습니다. 쓰지 않는 방의 칸까지 그대로 옮깁니다.
    for (const [id, v] of Object.entries(keep)) row[id] = v;
    for (const r of usable) {
      const cell = keep[r.id];
      if (!cell || cell === '배치금지') continue;
      row[r.id] = cell;
      cellOf.set(r.id, cell);
      taken.add(r.id);
      capOfRoom.set(r.id, r.capFor(cell));
    }

    // 시험실을 과목별로 모읍니다. 이 교시 과목이 아닌 칸은 건드리지 않습니다.
    const bySubject = new Map<string, Room[]>();
    const seenCell = new Map<string, string>();   // 칸 -> 먼저 나온 방 이름
    const unknown: string[] = [];
    const doubled: string[] = [];
    for (const r of usable) {
      const cell = cellOf.get(r.id);
      if (cell === undefined || isWaitCell(cell)) continue;
      const text = String(cell);
      const subject = entries.get(text as SubjectBanKey)?.subject
        ?? ps.subjects.find(s => text.startsWith(`${s}-`));
      if (!subject) continue;
      /*
       * 같은 칸이 두 방에 적혀 있으면 한 방은 빕니다. 확정도 '중복 편성'으로
       * 막으므로, 조용히 넘기지 않고 짚어 줍니다.
       */
      const before = seenCell.get(text);
      if (before) doubled.push(`${text}(${before}, ${r.name})`);
      else seenCell.set(text, r.name);
      // 편성현황에 없는 분반 이름이면 그 칸에 누구를 앉힐지 알 수 없습니다.
      if (!entries.has(text as SubjectBanKey) && !text.endsWith('실')) unknown.push(`${r.name}(${text})`);
      bySubject.set(subject, [...(bySubject.get(subject) ?? []), r]);
    }
    if (doubled.length > 0) {
      notes.push(`같은 칸이 두 곳에 적혀 있습니다 — ${doubled.join(', ')}. 한 곳은 비게 되고 확정도 막힙니다.`);
    }
    if (unknown.length > 0) {
      notes.push(
        `편성현황에서 찾지 못한 분반 칸이 있습니다 — ${unknown.join(', ')}. ` +
        `그 칸에는 남은 학생을 채워 넣었으니, 칸 이름이 맞는지 보세요.`
      );
    }

    for (const [subject, rs] of bySubject) {
      // ① 분반이 적힌 방부터. 그 분반 명단이 통째로 들어갑니다.
      const banRooms = rs.filter(r => entries.has(String(cellOf.get(r.id)) as SubjectBanKey));
      for (const r of banRooms) {
        const e = entries.get(String(cellOf.get(r.id)) as SubjectBanKey)!;
        for (const st of membersOfBan(e, entries, students, neis)) {
          if (placements[keyOf(st)]) continue;
          put(st, r.id);
        }
      }
      // ② 남은 응시자는 분반이 없는 방에 고르게. 그런 방이 없으면 있는 방에.
      const open = rs.filter(r => !banRooms.includes(r));
      const target = open.length > 0 ? open : rs;
      const rest = students
        .filter(st => st.subjects.includes(subject) && !placements[keyOf(st)])
        .sort(byNum);
      for (const st of rest) put(st, bestRoom(st, target)!.id);
    }

    // 칸이 모자라 갈 곳이 없는 응시자는 그대로 알립니다. 조용히 지우지 않습니다.
    for (const st of students) {
      if (takes(st) && !placements[keyOf(st)]) unseated.push(st);
    }
  }
}

/**
 * 그 반의 제 교실. 반명이 같은 방을 먼저 찾고, 없을 때만 고사실명으로 찾습니다.
 * 고사실명이 반명과 같은 학교('1반' 교실)에서 반끼리 교실을 맞바꾸면, 둘을 한꺼번에
 * 보았을 때 한 반에 집이 두 개 생겨 학생이 갈라집니다.
 */
function homeOf<T extends { banName: string; name: string }>(rooms: T[], ban: string): T | undefined {
  return rooms.find(r => r.banName === ban) ?? rooms.find(r => r.name === ban);
}
