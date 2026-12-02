import React, { useState, useRef, useEffect } from 'react';
import { motion, AnimatePresence } from 'framer-motion';
import { DayScheduleRecord, ShiftDefinition, TaskItem, MemoMessage } from '../types/shift';
import { Briefcase, MessageSquare, Bell, Plus, Trash2, Edit3, Check, Send, X } from 'lucide-react';

interface Props {
  dateStr: string;
  record: DayScheduleRecord | undefined;
  shifts: ShiftDefinition[];
  shiftsMap: Record<string, ShiftDefinition>;
  onUpdateRecord: (updated: DayScheduleRecord) => void;
  userNames: { userNameA: string; userNameB: string; currentUserRole: 'A' | 'B' };
}

export const SelectedDaySheet: React.FC<Props> = ({
  dateStr,
  record,
  shifts,
  shiftsMap,
  onUpdateRecord,
  userNames,
}) => {
  const [newText, setNewText] = useState('');
  const [newMemoText, setNewMemoText] = useState('');
  const [editingPerson, setEditingPerson] = useState<'A' | 'B' | null>(null);
  const chatScrollRef = useRef<HTMLDivElement | null>(null);

  const currentRecord: DayScheduleRecord = record || {
    dateStr,
    shiftAId: 'shift_rest',
    shiftBId: 'shift_rest',
    personalNotes: [],
    sharedMemo: '',
    sharedMessages: [],
    deletedMessageIds: [],
    alarmEnabled: true,
  };

  const chatMessages: MemoMessage[] = React.useMemo(() => {
    const deletedSet = new Set(currentRecord.deletedMessageIds || []);
    if (currentRecord.sharedMessages && currentRecord.sharedMessages.length > 0) {
      return currentRecord.sharedMessages.filter(m => !deletedSet.has(m.id));
    }
    const legacyId = `legacy_${dateStr}`;
    if (currentRecord.sharedMemo && currentRecord.sharedMemo.trim() && !deletedSet.has(legacyId)) {
      return [
        {
          id: legacyId,
          senderRole: userNames.currentUserRole === 'A' ? 'B' : 'A',
          text: currentRecord.sharedMemo.trim(),
          createdAt: '历史留言',
          timestamp: 0,
        },
      ];
    }
    return [];
  }, [currentRecord.sharedMessages, currentRecord.sharedMemo, currentRecord.deletedMessageIds, dateStr, userNames.currentUserRole]);

  useEffect(() => {
    if (chatScrollRef.current) {
      chatScrollRef.current.scrollTop = chatScrollRef.current.scrollHeight;
    }
  }, [chatMessages.length, dateStr]);

  const handleSendMemo = () => {
    const trimmed = newMemoText.trim();
    if (!trimmed) return;
    const now = new Date();
    const ts = now.getTime();
    const timeStr = `${String(now.getHours()).padStart(2, '0')}:${String(now.getMinutes()).padStart(2, '0')}`;
    const nextMsg: MemoMessage = {
      id: `${ts}_${Math.random().toString(36).slice(2, 6)}`,
      senderRole: userNames.currentUserRole,
      text: trimmed,
      createdAt: timeStr,
      timestamp: ts,
    };
    // 保留所有历史消息（包括由旧版 sharedMemo 转过来的历史留言），按时间顺序追加
    const nextMessages = [...chatMessages, nextMsg];
    const summaryText = nextMessages
      .map(m => `${m.senderRole === 'A' ? userNames.userNameA : userNames.userNameB}: ${m.text}`)
      .join('\n');
    onUpdateRecord({
      ...currentRecord,
      sharedMessages: nextMessages,
      sharedMemo: summaryText,
    });
    setNewMemoText('');
  };

  const handleDeleteMemo = (msgId: string) => {
    const nextDeleted = Array.from(new Set([...(currentRecord.deletedMessageIds || []), msgId]));
    const nextMessages = chatMessages.filter(m => m.id !== msgId);
    const summaryText = nextMessages
      .map(m => `${m.senderRole === 'A' ? userNames.userNameA : userNames.userNameB}: ${m.text}`)
      .join('\n');
    onUpdateRecord({
      ...currentRecord,
      sharedMessages: nextMessages,
      deletedMessageIds: nextDeleted,
      sharedMemo: summaryText,
    });
  };

  const shiftA = shiftsMap[currentRecord.shiftAId];
  const shiftB = shiftsMap[currentRecord.shiftBId];
  const isTogether = shiftA?.category === 'rest' && shiftB?.category === 'rest';

  const handleToggleTask = (taskId: string) => {
    const updatedTasks = currentRecord.personalNotes.map(t =>
      t.id === taskId ? { ...t, completed: !t.completed } : t
    );
    onUpdateRecord({ ...currentRecord, personalNotes: updatedTasks });
  };

  const handleDeleteTask = (taskId: string, e: React.MouseEvent) => {
    e.stopPropagation();
    e.preventDefault();
    const updatedTasks = currentRecord.personalNotes.filter(t => t.id !== taskId);
    onUpdateRecord({ ...currentRecord, personalNotes: updatedTasks });
  };

  const handleAddTask = () => {
    if (!newText.trim()) return;
    const newTask: TaskItem = {
      id: Date.now().toString(),
      text: newText.trim(),
      completed: false,
      createdAt: new Date().toLocaleTimeString().slice(0, 5),
    };
    onUpdateRecord({
      ...currentRecord,
      personalNotes: [...currentRecord.personalNotes, newTask],
    });
    setNewText('');
  };


  const handleToggleAlarm = () => {
    onUpdateRecord({
      ...currentRecord,
      alarmEnabled: !currentRecord.alarmEnabled,
    });
  };

  const handleSelectShift = (person: 'A' | 'B', shiftId: string) => {
    onUpdateRecord({
      ...currentRecord,
      shiftAId: person === 'A' ? shiftId : currentRecord.shiftAId,
      shiftBId: person === 'B' ? shiftId : currentRecord.shiftBId,
    });
    setEditingPerson(null);
  };

  return (
    <motion.div 
      key={dateStr}
      initial={{ opacity: 0, y: 40 }}
      animate={{ opacity: 1, y: 0 }}
      transition={{ type: 'spring', bounce: 0, duration: 0.4 }}
      className="mt-2.5 liquid-card rounded-3xl p-3.5 shadow-lg space-y-2.5"
    >
      {/* 头部标题与闹钟联动 */}
      <div className="flex items-center justify-between pb-2 border-b border-gray-100">
        <div>
          <div className="flex items-center gap-1.5">
            <span className="font-bold text-gray-900 text-xs">{dateStr}</span>
            <span className={`text-[9px] px-2 py-0.5 rounded-full font-bold border ${
              isTogether 
                ? 'bg-rose-50 text-rose-700 border-rose-200' 
                : 'bg-amber-50 text-amber-800 border-amber-200'
            }`}>
              {isTogether ? '☀️ 双方同休' : `${shiftA?.name || '早班'} · ${shiftB?.name || '休'}`}
            </span>
          </div>
          <p className="text-[10px] text-gray-500 mt-0.5">
            {userNames.userNameA} ({shiftA?.startTime}-{shiftA?.endTime}) | {userNames.userNameB} ({shiftB?.startTime}-{shiftB?.endTime})
          </p>
        </div>
        <button
          onClick={handleToggleAlarm}
          className={`text-[10px] px-2.5 py-0.5 rounded-full font-medium border flex items-center gap-1 motion-press ${
            currentRecord.alarmEnabled
              ? 'bg-sunrise-50 text-sunrise-600 border-sunrise-200'
              : 'bg-gray-100 text-gray-400 border-gray-200'
          }`}
        >
          <Bell className="w-3 h-3" />
          <span>{currentRecord.alarmEnabled ? '闹钟自适应' : '已静音'}</span>
        </button>
      </div>

      {/* 单日排班快速调整 */}
      <div className="space-y-1.5">
        <div className="grid grid-cols-2 gap-2">
          {([
            { role: 'A' as const, label: userNames.userNameA, shift: shiftA },
            { role: 'B' as const, label: userNames.userNameB, shift: shiftB },
          ]).map(({ role, label, shift }) => {
            const isEditing = editingPerson === role;
            return (
              <button
                key={role}
                type="button"
                onClick={() => setEditingPerson(isEditing ? null : role)}
                className={`flex items-center justify-between px-2.5 py-1.5 rounded-2xl border text-left transition-all motion-press ${
                  isEditing
                    ? 'border-sunrise-400 bg-sunrise-50/70 ring-1 ring-sunrise-400'
                    : 'border-gray-200/80 bg-white/70 hover:bg-white'
                }`}
              >
                <div className="min-w-0">
                  <div className="text-[9px] text-gray-400 truncate">{label} · 点击调班</div>
                  <div className="flex items-center gap-1 mt-0.5">
                    <span
                      className="text-[10px] font-bold px-1.5 py-0.5 rounded-md shrink-0"
                      style={{
                        backgroundColor: shift?.badgeBg || '#F3F4F6',
                        color: shift?.textColor || '#4B5563',
                      }}
                    >
                      {shift?.code || '休'}
                    </span>
                    <span className="text-[11px] font-bold text-gray-800 truncate">
                      {shift?.name || '轮休'}
                    </span>
                  </div>
                </div>
                <Edit3 className={`w-3.5 h-3.5 shrink-0 ml-1 ${isEditing ? 'text-sunrise-500' : 'text-gray-400'}`} />
              </button>
            );
          })}
        </div>

        <AnimatePresence initial={false}>
          {editingPerson && (
            <motion.div
              initial={{ opacity: 0, height: 0 }}
              animate={{ opacity: 1, height: 'auto' }}
              exit={{ opacity: 0, height: 0 }}
              transition={{ duration: 0.2 }}
              className="overflow-hidden"
            >
              <div className="p-2 rounded-2xl bg-gray-50/90 border border-gray-200/80 space-y-1.5">
                <div className="text-[10px] font-bold text-gray-600">
                  为 {editingPerson === 'A' ? userNames.userNameA : userNames.userNameB} 选择 {dateStr} 的班次：
                </div>
                <div className="flex flex-wrap gap-1.5">
                  {shifts.map(s => {
                    const activeId = editingPerson === 'A' ? currentRecord.shiftAId : currentRecord.shiftBId;
                    const isSelected = activeId === s.id;
                    return (
                      <button
                        key={s.id}
                        type="button"
                        onClick={() => handleSelectShift(editingPerson, s.id)}
                        className={`flex items-center gap-1 px-2.5 py-1 rounded-xl text-[10px] font-bold border transition-all motion-press ${
                          isSelected
                            ? 'ring-2 ring-sunrise-500 border-sunrise-500 shadow-sm'
                            : 'border-gray-200 bg-white hover:border-gray-300'
                        }`}
                        style={{
                          backgroundColor: isSelected ? s.badgeBg : undefined,
                          color: s.textColor,
                        }}
                      >
                        <span
                          className="w-4 h-4 rounded-md flex items-center justify-center text-[9px] font-bold"
                          style={{ backgroundColor: s.badgeBg, color: s.textColor }}
                        >
                          {s.code}
                        </span>
                        <span className="text-gray-800">{s.name}</span>
                        {isSelected && <Check className="w-3 h-3 text-sunrise-600" />}
                      </button>
                    );
                  })}
                </div>
              </div>
            </motion.div>
          )}
        </AnimatePresence>
      </div>

      {/* 个人工作专属备注 (To-Do 清单) */}
      <div className="p-2.5 rounded-2xl bg-amber-50/70 border border-amber-200/80">
        <div className="flex items-center justify-between mb-1.5">
          <span className="text-xs font-bold text-amber-900 flex items-center gap-1">
            <Briefcase className="w-3.5 h-3.5 text-amber-700" />
            <span>我的今日工作备注 (个人专属待办)</span>
          </span>
          <span className="text-[9px] text-amber-700 bg-amber-100 px-1.5 py-0.5 rounded font-mono">
            {currentRecord.personalNotes.length} 项任务
          </span>
        </div>

          <div className="flex flex-col gap-1 text-[11px]">
            <AnimatePresence initial={false}>
            {currentRecord.personalNotes.map(task => (
              <motion.label
                key={task.id}
                layout
                initial={{ opacity: 0, height: 0 }}
                animate={{ opacity: 1, height: 'auto' }}
                exit={{ opacity: 0, height: 0 }}
                whileTap={{ scale: 0.98 }}
                transition={{ duration: 0.2 }}
                className="flex items-center justify-between w-full text-gray-800 cursor-pointer overflow-hidden group"
              >
                <div className="flex items-center gap-1.5 flex-1">
                  <input
                    type="checkbox"
                    checked={task.completed}
                    onChange={() => handleToggleTask(task.id)}
                    className="rounded text-sunrise-500 accent-sunrise-500"
                  />
                  <span
                    className={`transition-all duration-300 ${
                      task.completed ? 'line-through text-gray-400' : 'font-medium text-gray-700'
                    }`}
                  >
                    {task.text}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={(e) => handleDeleteTask(task.id, e)}
                  className="p-1 rounded-md text-gray-300 hover:text-red-500 hover:bg-red-50 transition-colors"
                >
                  <Trash2 className="w-3.5 h-3.5" />
                </button>
              </motion.label>
            ))}
            </AnimatePresence>
          </div>

        <div className="mt-2 flex items-center gap-1">
          <input
            type="text"
            value={newText}
            onChange={e => setNewText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleAddTask()}
            placeholder="+ 添加今日工作备忘/交接事项..."
            className="flex-1 text-[10px] px-2.5 py-1 bg-white rounded-lg border border-amber-200 focus:outline-none focus:ring-1 focus:ring-sunrise-500"
          />
          <button
            onClick={handleAddTask}
            className="px-2.5 py-1 bg-amber-800 text-white text-[10px] rounded-lg font-bold motion-press flex items-center gap-0.5"
          >
            <Plus className="w-3 h-3" />
            <span>添加</span>
          </button>
        </div>
      </div>

      {/* 双人交班便签（微信对话气泡样式） */}
      <div className="rounded-2xl overflow-hidden border border-gray-200/80 dark:border-zinc-700/60 bg-[#EDEDED]/90 dark:bg-zinc-900/75">
        <div className="flex items-center justify-between px-3 py-2 bg-white/80 dark:bg-zinc-900/90 border-b border-gray-200/70 dark:border-zinc-800">
          <span className="font-bold text-gray-800 dark:text-zinc-100 text-[11px] flex items-center gap-1.5">
            <MessageSquare className="w-3.5 h-3.5 text-emerald-600" />
            <span>双人交班便签 (双方同步)</span>
          </span>
          <span className="text-[9px] text-gray-500 dark:text-zinc-400 bg-gray-100 dark:bg-zinc-800 px-1.5 py-0.5 rounded-full">
            我：{userNames.currentUserRole === 'A' ? userNames.userNameA : userNames.userNameB} (右侧)
          </span>
        </div>

        <div ref={chatScrollRef} className="max-h-56 overflow-y-auto space-y-2.5 p-2.5">
          {chatMessages.length === 0 ? (
            <div className="text-center py-4 text-[10px] text-gray-400">
              还没有交班留言，像微信一样发一条给对方吧～
            </div>
          ) : (
            chatMessages.map((msg, idx) => {
              const isMine = msg.senderRole === userNames.currentUserRole;
              const senderName = msg.senderRole === 'A' ? userNames.userNameA : userNames.userNameB;
              const avatarChar = (senderName || (msg.senderRole === 'A' ? 'A' : 'B')).slice(0, 1);
              const prevMsg = idx > 0 ? chatMessages[idx - 1] : null;
              const showTimeDivider = !prevMsg || prevMsg.createdAt !== msg.createdAt;
              return (
                <React.Fragment key={msg.id}>
                  {showTimeDivider && (
                    <div className="flex justify-center my-1">
                      <span className="text-[9px] text-gray-500 dark:text-zinc-400 bg-black/5 dark:bg-white/10 px-2 py-0.5 rounded-full">
                        {msg.createdAt}
                      </span>
                    </div>
                  )}
                  <div
                    className={`flex items-start gap-2 ${isMine ? 'flex-row-reverse' : 'flex-row'}`}
                  >
                    {/* 微信风格圆角头像 */}
                    <div
                      className={`w-7 h-7 rounded-lg flex items-center justify-center text-[11px] font-bold shrink-0 shadow-sm ${
                        isMine
                          ? 'bg-gradient-to-br from-sunrise-500 to-sunrise-600 text-white'
                          : 'bg-gradient-to-br from-tealpartner-500 to-tealpartner-600 text-white'
                      }`}
                    >
                      {avatarChar}
                    </div>

                    {/* 昵称与聊天气泡 */}
                    <div className={`flex flex-col max-w-[75%] ${isMine ? 'items-end' : 'items-start'}`}>
                      <div className="text-[9px] text-gray-400 mb-0.5 px-0.5">
                        {senderName}
                      </div>
                      <div className={`flex items-center gap-1 group ${isMine ? 'flex-row-reverse' : 'flex-row'}`}>
                        <div
                          className={`relative px-3 py-1.5 rounded-xl text-[11.5px] leading-snug break-words shadow-sm ${
                            isMine
                              ? 'bg-[#95EC69] text-gray-900 rounded-tr-none'
                              : 'bg-white dark:bg-zinc-800 text-gray-800 dark:text-zinc-100 rounded-tl-none'
                          }`}
                        >
                          {msg.text}
                        </div>
                        {isMine && (
                          <button
                            type="button"
                            onClick={() => handleDeleteMemo(msg.id)}
                            title="撤回/删除"
                            className="p-0.5 text-gray-400 hover:text-red-500 opacity-60 hover:opacity-100 transition-opacity"
                          >
                            <X className="w-3 h-3" />
                          </button>
                        )}
                      </div>
                    </div>
                  </div>
                </React.Fragment>
              );
            })
          )}
        </div>

        <div className="flex items-center gap-1.5 p-2 bg-[#F7F7F7] dark:bg-zinc-900/95 border-t border-gray-200/80 dark:border-zinc-800">
          <input
            type="text"
            value={newMemoText}
            onChange={e => setNewMemoText(e.target.value)}
            onKeyDown={e => e.key === 'Enter' && handleSendMemo()}
            placeholder="输入交班留言..."
            className="flex-1 text-[11px] px-2.5 py-1.5 bg-white dark:bg-zinc-800 rounded-lg border border-gray-200/80 dark:border-zinc-700 focus:outline-none focus:ring-1 focus:ring-emerald-500"
          />
          <button
            type="button"
            onClick={handleSendMemo}
            className="px-3 py-1.5 bg-[#07C160] hover:bg-[#06AD56] text-white text-[11px] rounded-lg font-bold motion-press flex items-center gap-1 shrink-0"
          >
            <Send className="w-3 h-3" />
            <span>发送</span>
          </button>
        </div>
      </div>
    </motion.div>
  );
};
