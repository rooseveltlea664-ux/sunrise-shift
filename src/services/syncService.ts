import { supabase } from './supabaseClient';
import { ShiftDefinition, DayScheduleRecord, MemoMessage } from '../types/shift';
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
  window.dispatchEvent(new Event('sunrise-sync-room-changed'));
};

export const clearSyncRoomCode = () => {
  localStorage.removeItem('sunrise_sync_room');
  window.dispatchEvent(new Event('sunrise-sync-room-changed'));
};

let activeRealtimeChannel: ReturnType<typeof supabase.channel> | null = null;
let activeRealtimeRoomCode = '';

/**
 * 订阅云端房间实时变更 (Supabase Realtime Broadcast + Postgres Changes 双通道)
 */
export const subscribeToRoom = (
  roomCode: string,
  onUpdate: (data: { schedules_json?: Record<string, DayScheduleRecord>; shifts_json?: ShiftDefinition[]; updated_at?: string }) => void,
  onSignal?: () => void
) => {
  if (!roomCode) return () => {};
  const channel = supabase
    .channel(`sync_room_${roomCode}`)
    .on('broadcast', { event: 'sync_update' }, () => {
      markSupabaseActive();
      onSignal?.();
    })
    .on(
      'postgres_changes',
      {
        event: '*',
        schema: 'public',
        table: 'sync_rooms',
        filter: `room_code=eq.${roomCode}`,
      },
      (payload) => {
        const record = payload.new as {
          schedules_json?: Record<string, DayScheduleRecord>;
          shifts_json?: ShiftDefinition[];
          updated_at?: string;
        } | undefined;
        if (record && (record.schedules_json || record.shifts_json)) {
          markSupabaseActive();
          onUpdate(record);
        }
      }
    )
    .subscribe();

  activeRealtimeChannel = channel;
  activeRealtimeRoomCode = roomCode;

  return () => {
    if (activeRealtimeChannel === channel) {
      activeRealtimeChannel = null;
      activeRealtimeRoomCode = '';
    }
    supabase.removeChannel(channel);
  };
};

export const checkRoomUpdatedAt = async (roomCode: string): Promise<string | null> => {
  if (!roomCode) return null;
  try {
    const { data, error } = await supabase
      .from('sync_rooms')
      .select('updated_at')
      .eq('room_code', roomCode)
      .maybeSingle();
    if (error || !data) return null;
    return data.updated_at || null;
  } catch {
    return null;
  }
};

/**
 * 合并双方同一天的交班对话消息，保留历史记录并过滤已删除消息
 */
export const mergeDayMessages = (
  primaryRec: DayScheduleRecord | undefined,
  secondaryRec: DayScheduleRecord | undefined
): { sharedMessages: MemoMessage[]; deletedMessageIds: string[]; sharedMemo: string } => {
  const deletedSet = new Set<string>([
    ...(primaryRec?.deletedMessageIds || []),
    ...(secondaryRec?.deletedMessageIds || []),
  ]);

  const msgMap = new Map<string, MemoMessage>();
  const addMessages = (rec?: DayScheduleRecord) => {
    if (!rec) return;
    const list = rec.sharedMessages || [];
    for (const m of list) {
      if (m && m.id && !deletedSet.has(m.id) && !msgMap.has(m.id)) {
        msgMap.set(m.id, m);
      }
    }
  };

  addMessages(secondaryRec);
  addMessages(primaryRec);

  const merged = Array.from(msgMap.values()).sort((a, b) => {
    const ta = a.timestamp || 0;
    const tb = b.timestamp || 0;
    if (ta !== tb) return ta - tb;
    return a.id.localeCompare(b.id);
  });

  const fallbackMemo = primaryRec?.sharedMemo || secondaryRec?.sharedMemo || '';
  const sharedMemo = merged.length > 0
    ? merged.map(m => m.text).join('\n')
    : fallbackMemo;

  return {
    sharedMessages: merged,
    deletedMessageIds: Array.from(deletedSet),
    sharedMemo,
  };
};

/**
 * 合并两份排班表中的双人交班气泡记录，以 primarySchedules 的排班字段为主，同时保留双方的聊天历史
 */
export const mergeSchedulesMessages = (
  primarySchedules: Record<string, DayScheduleRecord>,
  secondarySchedules: Record<string, DayScheduleRecord>
): Record<string, DayScheduleRecord> => {
  const result: Record<string, DayScheduleRecord> = { ...primarySchedules };
  const allDates = new Set([
    ...Object.keys(primarySchedules),
    ...Object.keys(secondarySchedules),
  ]);

  for (const dateStr of allDates) {
    const pri = primarySchedules[dateStr];
    const sec = secondarySchedules[dateStr];
    const base = pri || sec;
    if (!base) continue;

    const { sharedMessages, deletedMessageIds, sharedMemo } = mergeDayMessages(pri, sec);
    result[dateStr] = {
      ...base,
      sharedMessages,
      deletedMessageIds,
      sharedMemo,
    };
  }

  return result;
};

export const pushToCloud = async (roomCode: string, schedules?: Record<string, DayScheduleRecord>, shifts?: ShiftDefinition[]) => {
  if (!roomCode) return false;
  try {
    let currentSchedules = schedules || loadSchedules();
    const currentShifts = shifts || loadShifts();

    // 推送前先拉取云端现有消息记录并合并，避免覆盖对方刚发出的交班气泡
    const { data: remoteData } = await supabase
      .from('sync_rooms')
      .select('schedules_json')
      .eq('room_code', roomCode)
      .maybeSingle();

    if (remoteData?.schedules_json) {
      currentSchedules = mergeSchedulesMessages(currentSchedules, remoteData.schedules_json);
    }

    const nextUpdatedAt = new Date().toISOString();
    const { error } = await supabase
      .from('sync_rooms')
      .upsert({
        room_code: roomCode,
        schedules_json: currentSchedules,
        shifts_json: currentShifts,
        updated_at: nextUpdatedAt
      }, { onConflict: 'room_code' });

    if (error) {
      console.error('Cloud Push Error:', error);
      return false;
    }
    markSupabaseActive();

    // 主动发送 Broadcast 实时通知，让另一端（网页/App）毫秒级感知变更
    if (activeRealtimeChannel && activeRealtimeRoomCode === roomCode) {
      activeRealtimeChannel.send({
        type: 'broadcast',
        event: 'sync_update',
        payload: { updated_at: nextUpdatedAt },
      }).catch(() => {});
    }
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
