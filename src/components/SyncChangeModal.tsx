import React from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { BellRing, CalendarClock, MessageSquareHeart, ArrowRight } from 'lucide-react';
import { SyncChangeSummary } from '../services/syncService';

interface Props {
  summary: SyncChangeSummary | null;
  onAcknowledge: (fingerprint: string) => void;
}

export const SyncChangeModal: React.FC<Props> = ({ summary, onAcknowledge }) => {
  return (
    <AnimatePresence>
      {summary && (
        <motion.div
          initial={{ opacity: 0 }}
          animate={{ opacity: 1 }}
          exit={{ opacity: 0 }}
          className="fixed inset-0 z-[100] flex items-center justify-center p-4 bg-black/45 backdrop-blur-sm"
        >
          <motion.div
            initial={{ opacity: 0, scale: 0.94, y: 16 }}
            animate={{ opacity: 1, scale: 1, y: 0 }}
            exit={{ opacity: 0, scale: 0.94, y: 16 }}
            transition={{ type: 'spring', bounce: 0.15, duration: 0.35 }}
            className="w-full max-w-sm liquid-card rounded-3xl p-5 shadow-2xl border border-white/40 dark:border-zinc-700/60 space-y-4"
          >
            <div className="flex items-center gap-2.5">
              <div className="w-9 h-9 rounded-2xl bg-sunrise-500/15 text-sunrise-600 flex items-center justify-center shrink-0">
                <BellRing className="w-5 h-5" />
              </div>
              <div>
                <h3 className="text-sm font-bold text-gray-900 dark:text-zinc-100">
                  云端同步变更提醒
                </h3>
                <p className="text-[11px] text-gray-500 dark:text-zinc-400">
                  检测到对方更新了以下内容
                </p>
              </div>
            </div>

            <div className="max-h-64 overflow-y-auto space-y-3 pr-1">
              {summary.scheduleChanges.length > 0 && (
                <div className="p-3 rounded-2xl bg-amber-50/80 dark:bg-amber-950/30 border border-amber-200/70 dark:border-amber-800/40 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-amber-900 dark:text-amber-300">
                    <CalendarClock className="w-3.5 h-3.5" />
                    <span>排班变更 ({summary.scheduleChanges.length} 项)</span>
                  </div>
                  <div className="space-y-1">
                    {summary.scheduleChanges.map((item, idx) => (
                      <div
                        key={`${item.dateStr}-${item.personLabel}-${idx}`}
                        className="text-[11px] text-gray-700 dark:text-zinc-200 flex items-center justify-between gap-2 bg-white/70 dark:bg-zinc-900/50 rounded-xl px-2.5 py-1.5"
                      >
                        <span className="font-mono text-[10px] text-gray-500 dark:text-zinc-400 shrink-0">
                          {item.dateStr} · {item.personLabel}
                        </span>
                        <span className="flex items-center gap-1 font-medium truncate">
                          <span className="text-gray-400 truncate max-w-[68px]">{item.oldShiftName}</span>
                          <ArrowRight className="w-3 h-3 text-sunrise-500 shrink-0" />
                          <span className="text-sunrise-600 dark:text-sunrise-400 font-bold truncate max-w-[68px]">
                            {item.newShiftName}
                          </span>
                        </span>
                      </div>
                    ))}
                  </div>
                </div>
              )}

              {summary.memoChanges.length > 0 && (
                <div className="p-3 rounded-2xl bg-rose-50/80 dark:bg-rose-950/30 border border-rose-200/70 dark:border-rose-800/40 space-y-1.5">
                  <div className="flex items-center gap-1.5 text-xs font-bold text-rose-900 dark:text-rose-300">
                    <MessageSquareHeart className="w-3.5 h-3.5" />
                    <span>双人交班便签变更 ({summary.memoChanges.length} 项)</span>
                  </div>
                  <div className="space-y-1.5">
                    {summary.memoChanges.map((item, idx) => (
                      <div
                        key={`${item.dateStr}-memo-${idx}`}
                        className="text-[11px] text-gray-700 dark:text-zinc-200 bg-white/70 dark:bg-zinc-900/50 rounded-xl px-2.5 py-1.5"
                      >
                        <div className="font-mono text-[10px] text-gray-400 mb-0.5">{item.dateStr}</div>
                        <div className="leading-snug break-words">{item.memo}</div>
                      </div>
                    ))}
                  </div>
                </div>
              )}
            </div>

            <button
              type="button"
              onClick={() => onAcknowledge(summary.fingerprint)}
              className="w-full py-2.5 rounded-2xl bg-gradient-to-r from-sunrise-500 to-sunrise-600 text-white text-xs font-bold shadow-lg motion-press"
            >
              我知道了
            </button>
          </motion.div>
        </motion.div>
      )}
    </AnimatePresence>
  );
};
