import { describe, it, expect, beforeEach } from 'vitest';
import { takeBackup, listBackups, loadBackup, setBackupStore, AUTO_BACKUP_LIMIT_BYTES } from '../../src/store/autoBackup';

/** 자동 저장 기록: 바뀐 것이 있을 때만 쌓고, 100MB 를 넘으면 오래된 것부터 지운다. */
const mem = new Map<string, string>();
beforeEach(() => {
  mem.clear();
  setBackupStore({
    read: async k => mem.get(k) ?? null,
    write: async (k, v) => void mem.set(k, v),
    remove: async k => void mem.delete(k),
  });
});

const state = (over: any = {}) => ({
  activeGrade: '2', meta: { title: '시험', updatedAt: new Date().toISOString() },
  ui: { report: {} }, neis: [], ...over,
}) as any;

describe('자동 저장 기록', () => {
  it('바뀐 것이 없으면 다시 쌓지 않는다 (수정 시각·화면 선택만 다른 것은 같은 것)', async () => {
    expect(await takeBackup(state())).not.toBeNull();
    expect(await takeBackup(state({ ui: { report: { room: '2-1' } } }))).toBeNull();
    expect(await takeBackup(state({ neis: [1] }))).not.toBeNull();
    expect((await listBackups()).length).toBe(2);
  });

  it('force 면 같아도 쌓는다 (초기화 직전)', async () => {
    await takeBackup(state());
    expect(await takeBackup(state(), { force: true, reason: '초기화 전' })).not.toBeNull();
  });

  it('되살리면 저장한 그대로 나온다', async () => {
    const e = (await takeBackup(state({ neis: ['a'] })))!;
    expect((await loadBackup(e.id))!.neis).toEqual(['a']);
  });

  it('100MB 를 넘으면 오래된 것부터 지우고, 파일도 지운다', async () => {
    const big = 'x'.repeat(30 * 1024 * 1024); // 한 벌 약 30MB
    const ids: string[] = [];
    for (let i = 0; i < 5; i++) ids.push((await takeBackup(state({ neis: [big, i] })))!.id);
    const list = await listBackups();
    expect(list.reduce((n, e) => n + e.size, 0)).toBeLessThanOrEqual(AUTO_BACKUP_LIMIT_BYTES);
    expect(list.map(e => e.id)).toEqual(ids.slice(2)); // 가장 오래된 두 벌이 빠짐
    expect(mem.has(`_autosave_${ids[0]}`)).toBe(false);
    expect(mem.has(`_autosave_${ids[4]}`)).toBe(true);
  });
});

describe('자동 저장 기록이 꼬이지 않게', () => {
  it('동시에 저장해도 둘 다 목록에 남는다', async () => {
    await Promise.all([
      takeBackup(state({ neis: [1] })),
      takeBackup(state({ neis: [2] }), { force: true, reason: '초기화 전' }),
    ]);
    expect((await listBackups()).length).toBe(2);
  });

  it('목록 파일이 깨지면 바로 앞 목록으로 대신한다', async () => {
    await takeBackup(state({ neis: [1] }));
    await takeBackup(state({ neis: [2] }));
    mem.set('_autosave_index', '{"깨진');
    expect((await listBackups()).length).toBe(1);
  });

  it('되살리면 빠진 화면 선택 상태(ui)를 처음 상태로 채운다', async () => {
    const e = (await takeBackup(state({ neis: ['a'] })))!;
    expect((await loadBackup(e.id))!.ui.report.room).toBeNull();
  });
});
