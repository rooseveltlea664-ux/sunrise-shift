import { supabase } from './supabaseClient';
import { ShiftDefinition, DayScheduleRecord } from '../types/shift';
import { loadShifts, loadSchedules } from './storageService';

const LAST_PING_KEY = 'sunrise_last_supabase_ping';
const SYNC_ACK_FINGERPRINT_KEY = 'sunrise_sync_ack_fingerprint';
const SYNC_PENDING_CHANGES_KEY = 'sunrise_sync_pending_changes';
const KEEPALIVE_INTERVAL_MS = 24 * 60 * 60 * 1000; // 24 hours

export interface ScheduleChangeItem {
  dateStr: string;
  personLabel: string;
  oldShiftName: string;
  newShiftName: string;
}

export interface MemoChangeItem {
  dateStr: string;
  memo: string;
}

export interface SyncChangeSummary {
  fingerprint: string;
  scheduleChanges: ScheduleChangeItem[];
  memoChanges: MemoChangeItem[];
}

const markSupabaseActive = () => {
  try {
    localStorage.setItem(LAST_PING_KEY, Date.now().toString());
  } catch {
    // ignore storage errors
  }
};

export const getSyncRoomCode = (): string | null => {
  return localStorage.getItem('sunrise_sync_room');
};

export const setSyncRoomCode = (code: string) => {
  localStorage.setItem('sunrise_sync_room', code);
};

export const clearSyncRoomCode = () => {
  localStorage.removeItem('sunrise_sync_room');
};

export const pushToCloud = async (roomCode: string, schedules?: Record<string, DayScheduleRecord>, shifts?: ShiftDefinition[]) => {
  if (!roomCode) return false;
  try {
    const currentSchedules = schedules || loadSchedules();
    const currentShifts = shifts || loadShifts();

    const { error } = await supabase
      .from('sync_rooms')
      .upsert({
        room_code: roomCode,
        schedules_json: currentSchedules,
        shifts_json: currentShifts,
        updated_at: new Date().toISOString()
      }, { onConflict: 'room_code' });

    if (error) {
      console.error('Cloud Push Error:', error);
      return false;
    }
    markSupabaseActive();
    return true;
  } catch (err) {
    console.error('Push exception:', err);
    return false;
  }
};

export const pullFromCloud = async (roomCode: string) => {
  if (!roomCode) return null;
  try {
    const { data, error } = await supabase
      .from('sync_rooms')
      .select('*')
      .eq('room_code', roomCode)
      .single();

    if (error) {
      console.error('Cloud Pull Error:', error);
      return null;
    }
    markSupabaseActive();
    return data;
  } catch (err) {
    console.error('Pull exception:', err);
    return null;
  }
};

/**
 * 轻量级 Supabase 保活心跳：避免长时间无请求导致免费版项目被暂停
 */
export const keepAliveSupabase = async (force = false): Promise<boolean> => {
  try {
    if (!force) {
      const lastPing = Number(localStorage.getItem(LAST_PING_KEY) || '0');
      if (Date.now() - lastPing < KEEPALIVE_INTERVAL_MS) {
        return true;
      }
    }
    const { error } = await supabase
      .from('sync_rooms')
      .select('room_code')
      .limit(1);

    if (error) {
      console.warn('Supabase keep-alive warning:', error.message);
      return false;
    }
    markSupabaseActive();
    return true;
  } catch (err) {
    console.warn('Supabase keep-alive exception:', err);
    return false;
  }
};

export const detectSyncChanges = (
  localSchedules: Record<string, DayScheduleRecord>,
  cloudSchedules: Record<string, DayScheduleRecord>,
  shiftsMap: Record<string, ShiftDefinition>,
  userNames: { userNameA: string; userNameB: string }
): SyncChangeSummary | null => {
  const localKeys = Object.keys(localSchedules);
  if (localKeys.length === 0) return null;

  const scheduleChanges: ScheduleChangeItem[] = [];
  const memoChanges: MemoChangeItem[] = [];

  const sortedDates = Object.keys(cloudSchedules).sort();
  for (const dateStr of sortedDates) {
    const cloudRec = cloudSchedules[dateStr];
    if (!cloudRec) continue;
    const localRec = localSchedules[dateStr];

    const oldA = localRec?.shiftAId;
    const newA = cloudRec.shiftAId;
    if (oldA !== newA && (localRec || newA !== 'shift_rest')) {
      scheduleChanges.push({
        dateStr,
        personLabel: userNames.userNameA,
        oldShiftName: oldA ? (shiftsMap[oldA]?.name || oldA) : '未排班',
        newShiftName: shiftsMap[newA]?.name || newA,
      });
    }

    const oldB = localRec?.shiftBId;
    const newB = cloudRec.shiftBId;
    if (oldB !== newB && (localRec || newB !== 'shift_rest')) {
      scheduleChanges.push({
        dateStr,
        personLabel: userNames.userNameB,
        oldShiftName: oldB ? (shiftsMap[oldB]?.name || oldB) : '未排班',
        newShiftName: shiftsMap[newB]?.name || newB,
      });
    }

    const localMessages = localRec?.sharedMessages || [];
    const cloudMessages = cloudRec.sharedMessages || [];
    if (cloudMessages.length > 0) {
      const localIds = new Set(localMessages.map(m => m.id));
      const newMsgs = cloudMessages.filter(m => !localIds.has(m.id));
      if (newMsgs.length > 0) {
        const formatted = newMsgs
          .map(m => `${m.senderRole === 'A' ? userNames.userNameA : userNames.userNameB}: ${m.text}`)
          .join('\n');
        memoChanges.push({
          dateStr,
          memo: formatted,
        });
      }
    } else {
      const localMemo = (localRec?.sharedMemo || '').trim();
      const cloudMemo = (cloudRec.sharedMemo || '').trim();
      if (cloudMemo !== localMemo && cloudMemo.length > 0) {
        memoChanges.push({
          dateStr,
          memo: cloudMemo,
        });
      }
    }
  }

  if (scheduleChanges.length === 0 && memoChanges.length === 0) {
    return null;
  }

  const fingerprint = JSON.stringify({ scheduleChanges, memoChanges });
  return { fingerprint, scheduleChanges, memoChanges };
};

export const getAckedSyncFingerprint = (): string => {
  return localStorage.getItem(SYNC_ACK_FINGERPRINT_KEY) || '';
};

export const acknowledgeSyncChanges = (fingerprint: string) => {
  localStorage.setItem(SYNC_ACK_FINGERPRINT_KEY, fingerprint);
  localStorage.removeItem(SYNC_PENDING_CHANGES_KEY);
};

export const loadPendingSyncChanges = (): SyncChangeSummary | null => {
  try {
    const raw = localStorage.getItem(SYNC_PENDING_CHANGES_KEY);
    if (!raw) return null;
    const parsed = JSON.parse(raw) as SyncChangeSummary;
    if (!parsed?.fingerprint || parsed.fingerprint === getAckedSyncFingerprint()) {
      localStorage.removeItem(SYNC_PENDING_CHANGES_KEY);
      return null;
    }
    return parsed;
  } catch {
    return null;
  }
};

export const savePendingSyncChanges = (summary: SyncChangeSummary) => {
  localStorage.setItem(SYNC_PENDING_CHANGES_KEY, JSON.stringify(summary));
};
