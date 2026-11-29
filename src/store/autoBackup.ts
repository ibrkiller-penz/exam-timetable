import { get, set, del } from 'idb-keyval';
import { AppState, GradeId } from '../domain/types';

/**
 * 자동 저장 기록.
 *
 * 작업 상태는 고칠 때마다 한 벌만 덮어써 저장됩니다. 잘못 지우거나 초기화하면
 * 돌아갈 곳이 없습니다. 그래서 2분마다, 바뀐 것이 있을 때만 그 순간의 상태를
 * 한 벌씩 따로 쌓아 둡니다. 쌓인 크기가 100MB 를 넘으면 오래된 것부터 지웁니다.
 *
 * 어디에 쌓나
 *  - 오프라인(USB)판: exe 옆 save 폴더에 `_autosave_*.json` 파일로.
 *    이름이 `_` 로 시작해 '저장 파일 목록'에는 나오지 않습니다.
 *  - 웹: 이 브라우저의 IndexedDB 에. 서버로는 올리지 않습니다.
 */

export const AUTO_BACKUP_INTERVAL_MS = 2 * 60 * 1000;
export const AUTO_BACKUP_LIMIT_BYTES = 100 * 1024 * 1024;

export interface BackupEntry {
  id: string;
  /** 저장한 시각 (ISO). */
  at: string;
  /** 저장한 크기 (바이트). */
  size: number;
  title: string;
  activeGrade: GradeId;
  /** 내용의 지문. 바로 앞 기록과 같으면 바뀐 것이 없어 다시 쌓지 않습니다. */
  hash: string;
  /** 왜 저장했는지. 비어 있으면 2분 자동 저장. */
  reason?: string;
}

/** 저장할 곳. 오프라인판은 파일, 웹은 IndexedDB. 시험에서는 바꿔 끼웁니다. */
export interface BackupStore {
  read(key: string): Promise<string | null>;
  write(key: string, data: string): Promise<void>;
  remove(key: string): Promise<void>;
}

const INDEX_KEY = '_autosave_index';
const itemKey = (id: string) => `_autosave_${id}`;

const idbStore: BackupStore = {
  read: async key => (await get<string>(`exam-${key}`)) ?? null,
  write: (key, data) => set(`exam-${key}`, data),
  remove: key => del(`exam-${key}`),
};

const electronStore = (): BackupStore | null => {
  const api = typeof window !== 'undefined' ? window.electronAPI : undefined;
  if (!api) return null;
  return {
    read: async key => {
      const r = await api.loadFile(`${key}.json`);
      return r && r.success ? r.data : null;
    },
    write: async (key, data) => {
      const r = await api.saveFile(`${key}.json`, data);
      if (!r?.success) throw new Error(r?.error || '자동 저장 파일을 쓰지 못했습니다.');
    },
    remove: async key => { await api.deleteFile(`${key}.json`); },
  };
};

let override: BackupStore | null = null;
/** 시험용. 저장할 곳을 바꿔 끼웁니다. */
export const setBackupStore = (s: BackupStore | null) => { override = s; };
const store = (): BackupStore => override ?? electronStore() ?? idbStore;

const PREV_INDEX_KEY = '_autosave_index_prev';

const parseIndex = (raw: string | null): BackupEntry[] | null => {
  if (!raw) return null;
  try {
    const list = JSON.parse(raw);
    return Array.isArray(list) ? (list as BackupEntry[]) : null;
  } catch {
    return null;
  }
};

/**
 * 기록 목록. 목록 파일이 깨졌으면(USB 를 쓰는 중에 뽑는 등) 바로 앞 목록으로 대신합니다.
 * 빈 목록으로 덮어쓰면 그동안의 기록을 모두 잃기 때문입니다.
 */
export async function listBackups(): Promise<BackupEntry[]> {
  const s = store();
  try {
    return parseIndex(await s.read(INDEX_KEY)) ?? parseIndex(await s.read(PREV_INDEX_KEY)) ?? [];
  } catch {
    return [];
  }
}

const byteLength = (s: string) => new TextEncoder().encode(s).length;

/**
 * 내용 지문(FNV-1a). 화면 선택 상태(ui)는 빼고 셉니다. 고사실을 눌러 보기만 해도
 * 새 기록이 쌓이면 안 되기 때문입니다. 수정 시각도 뺍니다. 저장할 때마다 바뀝니다.
 */
const contentHash = (json: string): string => {
  let h = 0x811c9dc5;
  for (let i = 0; i < json.length; i++) {
    h ^= json.charCodeAt(i);
    h = Math.imul(h, 0x01000193);
  }
  return (h >>> 0).toString(16) + ':' + json.length;
};

/**
 * 지금 상태를 한 벌 쌓습니다. 바로 앞 기록과 같으면(바뀐 것 없음) 건너뜁니다.
 * force 를 주면 같아도 쌓습니다 (초기화 직전처럼 꼭 남겨야 할 때).
 * 쌓은 기록을 돌려주고, 건너뛰면 null.
 */
export function takeBackup(state: AppState, opts: { force?: boolean; reason?: string } = {}): Promise<BackupEntry | null> {
  // 한 번에 하나씩. 2분 저장과 초기화·되돌리기 직전 저장이 겹치면 목록을 서로 덮어씁니다.
  const run = queue.then(() => takeBackupNow(state, opts));
  queue = run.catch(() => undefined);
  return run;
}
let queue: Promise<unknown> = Promise.resolve();

async function takeBackupNow(state: AppState, opts: { force?: boolean; reason?: string }): Promise<BackupEntry | null> {
  const s = store();
  const list = await listBackups();
  // 화면 선택 상태(ui)와 수정 시각은 지문에서 뺍니다. 고사실을 눌러 보기만 해도 새 기록이 쌓이면 안 됩니다.
  // 지문용 문자열을 그대로 저장합니다(되살릴 때 ui 는 처음 상태로). 큰 자료를 두 번 펼치지 않으려고요.
  const { ui: _ui, ...rest } = state as AppState & { ui?: unknown };
  const data = JSON.stringify({ ...rest, meta: { ...rest.meta, updatedAt: undefined } });
  const hash = contentHash(data);
  if (!opts.force && list.length > 0 && list[list.length - 1].hash === hash) return null;

  const now = new Date();
  const entry: BackupEntry = {
    id: now.toISOString().replace(/[-:.TZ]/g, '') + Math.random().toString(36).slice(2, 6),
    at: now.toISOString(),
    size: byteLength(data),
    title: state.meta?.title || '',
    activeGrade: state.activeGrade,
    hash,
    ...(opts.reason ? { reason: opts.reason } : {}),
  };
  await s.write(itemKey(entry.id), data);
  const next = [...list, entry];

  // 100MB 를 넘으면 오래된 것부터 지웁니다. 방금 것 하나는 남깁니다.
  let total = next.reduce((n, e) => n + e.size, 0);
  const dropped: BackupEntry[] = [];
  while (total > AUTO_BACKUP_LIMIT_BYTES && next.length > 1) {
    const old = next.shift()!;
    total -= old.size;
    dropped.push(old);
  }
  // 목록을 먼저 바꾸고(앞 목록은 따로 남김) 그다음 파일을 지웁니다.
  // 순서가 거꾸로면 목록이 지워진 파일을 가리킬 수 있습니다.
  await s.write(PREV_INDEX_KEY, JSON.stringify(list));
  await s.write(INDEX_KEY, JSON.stringify(next));
  for (const old of dropped) {
    try { await s.remove(itemKey(old.id)); } catch { /* 이미 없으면 그만입니다 */ }
  }
  return entry;
}

export async function loadBackup(id: string): Promise<AppState | null> {
  const raw = await store().read(itemKey(id));
  if (!raw) return null;
  const saved = JSON.parse(raw) as AppState;
  // 저장할 때 뺀 화면 선택 상태를 처음 상태로 채웁니다.
  return saved.ui ? saved : { ...saved, ui: { selectedTimetableSlot: null, selectedPlacementCell: null,
    report: { day: null, period: null, room: null, ban: null, studentIdx: null, labelSelection: [] } } };
}

/**
 * 2분마다 자동 저장을 돌립니다. 멈추는 함수를 돌려줍니다.
 * ready 가 false 인 동안(앱이 아직 자료를 다 불러오지 않음)은 쌓지 않습니다.
 */
export function startAutoBackup(getState: () => AppState, ready: () => boolean): () => void {
  let busy = false;
  const tick = async () => {
    if (busy || !ready()) return;
    busy = true;
    try { await takeBackup(getState()); } catch (e) { console.warn('자동 저장 실패:', e); }
    finally { busy = false; }
  };
  const timer = setInterval(tick, AUTO_BACKUP_INTERVAL_MS);
  return () => clearInterval(timer);
}
