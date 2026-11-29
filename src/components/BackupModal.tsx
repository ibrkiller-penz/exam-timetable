import React, { useEffect, useState } from 'react';
import { History, X } from 'lucide-react';
import { useAppStore } from '../store/appStore';
import { listBackups, loadBackup, takeBackup, BackupEntry, AUTO_BACKUP_LIMIT_BYTES } from '../store/autoBackup';

const mb = (n: number) => (n / 1024 / 1024).toFixed(1);
const when = (iso: string) => {
  const d = new Date(iso);
  const p = (n: number) => String(n).padStart(2, '0');
  return `${d.getMonth() + 1}/${d.getDate()} ${p(d.getHours())}:${p(d.getMinutes())}`;
};

/**
 * 자동 저장 기록 창. 2분마다 쌓인 기록을 보여 주고, 고른 시점으로 되돌립니다.
 * 되돌리기 전 지금 상태도 한 벌 남겨 둡니다. 잘못 되돌려도 다시 돌아올 수 있게.
 */
export const BackupModal: React.FC<{ onClose: () => void; onRestored?: (msg: string) => void }> = ({ onClose, onRestored }) => {
  const loadSavedState = useAppStore(s => s.loadSavedState);
  const [list, setList] = useState<BackupEntry[] | null>(null);
  const [busy, setBusy] = useState(false);

  useEffect(() => { listBackups().then(l => setList([...l].reverse())); }, []);

  const total = (list ?? []).reduce((n, e) => n + e.size, 0);

  const restore = async (e: BackupEntry) => {
    if (!window.confirm(`${when(e.at)} 상태로 되돌릴까요?\n지금 상태는 자동 저장 기록에 따로 남겨 둡니다.`)) return;
    setBusy(true);
    try {
      let data;
      try { data = await loadBackup(e.id); } catch { data = null; }
      if (!data) { window.alert('이 기록을 읽지 못했습니다. 지워졌거나 파일이 깨졌을 수 있습니다.'); return; }
      // 지금 상태를 남기지 못해도(저장 공간 부족 등) 되돌리기는 할 수 있게 묻습니다.
      try {
        await takeBackup(useAppStore.getState(), { force: true, reason: '되돌리기 전' });
      } catch {
        if (!window.confirm('지금 상태를 자동 저장 기록에 남기지 못했습니다(저장 공간 부족일 수 있습니다).\n그래도 되돌릴까요?')) return;
      }
      await loadSavedState(data);
      onRestored?.(`${when(e.at)} 상태로 되돌렸습니다.`);
      onClose();
    } catch (err) {
      window.alert('되돌리지 못했습니다: ' + (err instanceof Error ? err.message : String(err)));
    } finally {
      setBusy(false);
    }
  };

  return (
    <div className="fixed inset-0 z-50 flex items-center justify-center bg-black bg-opacity-40 p-4">
      <div className="bg-white rounded-xl shadow-2xl w-[520px] max-h-[75vh] flex flex-col p-6 border border-gray-100">
        <div className="flex items-center justify-between pb-3 border-b border-gray-100 mb-3">
          <h3 className="text-lg font-bold text-[#005691] flex items-center gap-2"><History className="w-5 h-5" /> 자동 저장 기록</h3>
          <button onClick={onClose} className="p-1 rounded hover:bg-gray-100" aria-label="닫기"><X className="w-5 h-5" /></button>
        </div>
        <p className="text-[14px] text-slate-600 mb-3 leading-relaxed">
          작업 내용이 바뀌었으면 <strong>2분마다</strong> 한 벌씩 저장합니다. 모두 합쳐 {AUTO_BACKUP_LIMIT_BYTES / 1024 / 1024}MB를 넘으면 오래된 것부터 지웁니다.
          지금 {list?.length ?? 0}개 · {mb(total)}MB.
        </p>
        <div className="flex-1 overflow-auto border border-gray-200 rounded-lg">
          {list === null ? (
            <div className="py-10 text-center text-gray-400">불러오는 중…</div>
          ) : list.length === 0 ? (
            <div className="py-10 text-center text-gray-400">아직 기록이 없습니다. 작업을 하면 2분 뒤부터 쌓입니다.</div>
          ) : (
            <table className="w-full text-[14.5px]">
              <tbody className="divide-y divide-gray-100">
                {list.map(e => (
                  <tr key={e.id} className="hover:bg-gray-50">
                    <td className="py-2 px-3 font-bold whitespace-nowrap">{when(e.at)}</td>
                    <td className="py-2 px-2 text-slate-700">
                      {e.activeGrade}학년 · {e.title || '제목 없음'}
                      {e.reason && <span className="ml-1.5 text-[12.5px] text-amber-700">({e.reason})</span>}
                    </td>
                    <td className="py-2 px-2 text-slate-500 whitespace-nowrap text-right">{mb(e.size)}MB</td>
                    <td className="py-2 px-3 text-right">
                      <button
                        disabled={busy}
                        onClick={() => restore(e)}
                        className="px-3 py-1 rounded-lg bg-[#005691] text-white font-bold text-[13.5px] disabled:opacity-50"
                      >
                        되돌리기
                      </button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          )}
        </div>
      </div>
    </div>
  );
};
