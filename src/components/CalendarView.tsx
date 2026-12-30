import React, { useMemo, useState } from 'react';
import { ChevronLeft, ChevronRight, Clock, MapPin, Plus, Trash2, Users, X } from 'lucide-react';
import { removeCalendarEvent, saveCalendarEvent } from '../lib/dataService';
import { CalendarEvent, UserProfile } from '../types/mail';

interface CalendarViewProps {
  profile: UserProfile;
  events: CalendarEvent[];
  prefillTitle?: string;
  onRefresh: () => Promise<void>;
}

const WEEKDAYS = ['Sun', 'Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat'];
const COLOR_DOT: Record<CalendarEvent['color'], string> = {
  cobalt: 'bg-[#0F4C81] dark:bg-sky-400',
  emerald: 'bg-emerald-600 dark:bg-emerald-400',
  amber: 'bg-amber-600 dark:bg-amber-400',
  slate: 'bg-slate-500 dark:bg-slate-400',
};

function formatDateKey(y: number, m: number, d: number): string {
  return `${y}-${String(m + 1).padStart(2, '0')}-${String(d).padStart(2, '0')}`;
}

export const CalendarView: React.FC<CalendarViewProps> = ({
  profile,
  events,
  prefillTitle = '',
  onRefresh,
}) => {
  const today = new Date();
  const todayKey = formatDateKey(today.getFullYear(), today.getMonth(), today.getDate());
  const [cursorYear, setCursorYear] = useState(today.getFullYear());
  const [cursorMonth, setCursorMonth] = useState(today.getMonth());
  const [selectedDate, setSelectedDate] = useState(todayKey);
  const [showModal, setShowModal] = useState(Boolean(prefillTitle));
  const [editing, setEditing] = useState<CalendarEvent | null>(null);

  const [title, setTitle] = useState(prefillTitle);
  const [date, setDate] = useState(todayKey);
  const [startTime, setStartTime] = useState('09:30');
  const [endTime, setEndTime] = useState('10:30');
  const [location, setLocation] = useState('');
  const [attendeesStr, setAttendeesStr] = useState('');
  const [description, setDescription] = useState('');
  const [color, setColor] = useState<CalendarEvent['color']>('cobalt');
  const [saving, setSaving] = useState(false);

  const monthLabel = new Date(cursorYear, cursorMonth, 1).toLocaleDateString([], {
    month: 'long',
    year: 'numeric',
  });

  const calendarCells = useMemo(() => {
    const firstDay = new Date(cursorYear, cursorMonth, 1).getDay();
    const daysInMonth = new Date(cursorYear, cursorMonth + 1, 0).getDate();
    const cells: { key: string; day: number | null }[] = [];
    for (let i = 0; i < firstDay; i++) cells.push({ key: `pad-${i}`, day: null });
    for (let d = 1; d <= daysInMonth; d++) {
      cells.push({ key: formatDateKey(cursorYear, cursorMonth, d), day: d });
    }
    while (cells.length % 7 !== 0) {
      cells.push({ key: `end-${cells.length}`, day: null });
    }
    return cells;
  }, [cursorYear, cursorMonth]);

  const eventsByDate = useMemo(() => {
    const map = new Map<string, CalendarEvent[]>();
    events.forEach((evt) => {
      const list = map.get(evt.date) || [];
      list.push(evt);
      map.set(evt.date, list);
    });
    map.forEach((list) => list.sort((a, b) => a.startTime.localeCompare(b.startTime)));
    return map;
  }, [events]);

  const dayEvents = eventsByDate.get(selectedDate) || [];
  const upcomingEvents = [...events]
    .sort((a, b) => `${a.date} ${a.startTime}`.localeCompare(`${b.date} ${b.startTime}`))
    .slice(0, 6);

  const openCreate = (targetDate: string) => {
    setEditing(null);
    setTitle('');
    setDate(targetDate);
    setStartTime('09:30');
    setEndTime('10:30');
    setLocation('');
    setAttendeesStr('');
    setDescription('');
    setColor('cobalt');
    setShowModal(true);
  };

  const openEdit = (evt: CalendarEvent) => {
    setEditing(evt);
    setTitle(evt.title);
    setDate(evt.date);
    setStartTime(evt.startTime);
    setEndTime(evt.endTime);
    setLocation(evt.location);
    setAttendeesStr(evt.attendees.join(', '));
    setDescription(evt.description);
    setColor(evt.color);
    setShowModal(true);
  };

  const handleSave = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!title.trim()) return;
    setSaving(true);
    try {
      const attendees = attendeesStr
        .split(',')
        .map((s) => s.trim())
        .filter(Boolean);
      await saveCalendarEvent(
        profile.uid,
        {
          title: title.trim(),
          date,
          startTime,
          endTime,
          location: location.trim(),
          attendees,
          description: description.trim(),
          color,
        },
        editing?.id
      );
      setSelectedDate(date);
      setShowModal(false);
      await onRefresh();
    } finally {
      setSaving(false);
    }
  };

  const handleDelete = async (eventId: string) => {
    await removeCalendarEvent(profile.uid, eventId);
    setShowModal(false);
    await onRefresh();
  };

  const prevMonth = () => {
    if (cursorMonth === 0) {
      setCursorMonth(11);
      setCursorYear((y) => y - 1);
    } else {
      setCursorMonth((m) => m - 1);
    }
  };

  const nextMonth = () => {
    if (cursorMonth === 11) {
      setCursorMonth(0);
      setCursorYear((y) => y + 1);
    } else {
      setCursorMonth((m) => m + 1);
    }
  };

  return (
    <div className="flex-1 flex flex-col min-h-0 overflow-y-auto p-6">
      <div className="flex flex-wrap items-center justify-between gap-4 pb-5 border-b border-slate-200 dark:border-slate-800">
        <div>
          <h1 className="font-display text-2xl font-bold tracking-tight text-slate-900 dark:text-slate-100">
            Calendar
          </h1>
          <p className="text-xs text-slate-500 dark:text-slate-400 mt-0.5">
            Encrypted personal and team schedule · {events.length} events
          </p>
        </div>

        <div className="flex items-center gap-2">
          <div className="flex items-center border border-slate-200 dark:border-slate-700 rounded-lg bg-white dark:bg-[#111827]">
            <button
              type="button"
              onClick={prevMonth}
              aria-label="Previous month"
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-l-lg"
            >
              <ChevronLeft className="w-4 h-4" />
            </button>
            <span className="px-3 text-xs font-semibold text-slate-800 dark:text-slate-100 min-w-[130px] text-center">
              {monthLabel}
            </span>
            <button
              type="button"
              onClick={nextMonth}
              aria-label="Next month"
              className="p-2 text-slate-600 dark:text-slate-300 hover:bg-slate-50 dark:hover:bg-slate-800 rounded-r-lg"
            >
              <ChevronRight className="w-4 h-4" />
            </button>
          </div>
          <button
            type="button"
            onClick={() => openCreate(selectedDate)}
            className="inline-flex items-center gap-1.5 px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 whitespace-nowrap"
          >
            <Plus className="w-3.5 h-3.5" />
            <span>New Event</span>
          </button>
        </div>
      </div>

      <div className="mt-6 grid lg:grid-cols-12 gap-6 items-start">
        {/* Month Grid */}
        <div className="lg:col-span-8 bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl overflow-hidden">
          <div className="grid grid-cols-7 border-b border-slate-200 dark:border-slate-800 bg-slate-50/60 dark:bg-slate-900/60">
            {WEEKDAYS.map((day) => (
              <div key={day} className="py-2.5 text-center text-xs font-medium text-slate-500 dark:text-slate-400">
                {day}
              </div>
            ))}
          </div>
          <div className="grid grid-cols-7 divide-x divide-y divide-slate-100 dark:divide-slate-800/70">
            {calendarCells.map((cell) => {
              if (!cell.day) {
                return <div key={cell.key} className="h-24 bg-slate-50/40 dark:bg-slate-900/30" />;
              }
              const dayList = eventsByDate.get(cell.key) || [];
              const isSelected = cell.key === selectedDate;
              const isToday = cell.key === todayKey;
              return (
                <button
                  key={cell.key}
                  type="button"
                  onClick={() => setSelectedDate(cell.key)}
                  className={`h-24 p-2 text-left flex flex-col transition-colors ${
                    isSelected
                      ? 'bg-[#0F4C81]/5 dark:bg-sky-500/10'
                      : 'hover:bg-slate-50 dark:hover:bg-slate-800/50'
                  }`}
                >
                  <span
                    className={`font-mono tabular-nums text-xs inline-flex items-center justify-center w-6 h-6 rounded-md ${
                      isToday
                        ? 'bg-[#0F4C81] dark:bg-sky-600 text-white font-semibold'
                        : isSelected
                          ? 'text-[#0F4C81] dark:text-sky-400 font-semibold'
                          : 'text-slate-700 dark:text-slate-300'
                    }`}
                  >
                    {cell.day}
                  </span>
                  <div className="mt-1 space-y-1 w-full overflow-hidden">
                    {dayList.slice(0, 2).map((evt) => (
                      <div key={evt.id} className="flex items-center gap-1 text-[11px] text-slate-700 dark:text-slate-200 truncate">
                        <span className={`w-1.5 h-1.5 rounded-full shrink-0 ${COLOR_DOT[evt.color]}`} />
                        <span className="truncate">{evt.title}</span>
                      </div>
                    ))}
                    {dayList.length > 2 && (
                      <p className="text-[10px] font-mono text-slate-500 dark:text-slate-400">
                        +{dayList.length - 2} more
                      </p>
                    )}
                  </div>
                </button>
              );
            })}
          </div>
        </div>

        {/* Selected Day + Upcoming Agenda */}
        <div className="lg:col-span-4 space-y-6">
          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <div className="flex items-center justify-between gap-2 pb-3 border-b border-slate-200 dark:border-slate-800">
              <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 tabular-nums">
                {selectedDate}
              </h2>
              <button
                type="button"
                onClick={() => openCreate(selectedDate)}
                className="text-xs font-medium text-[#0F4C81] dark:text-sky-400 hover:underline"
              >
                Add event
              </button>
            </div>
            {dayEvents.length === 0 ? (
              <p className="py-6 text-xs text-slate-500 dark:text-slate-400">
                No events scheduled for this date.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {dayEvents.map((evt) => (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => openEdit(evt)}
                    className="w-full py-3 text-left hover:bg-slate-50 dark:hover:bg-slate-800/40 rounded-lg px-1 transition-colors"
                  >
                    <div className="flex items-center gap-2">
                      <span className={`w-2 h-2 rounded-full shrink-0 ${COLOR_DOT[evt.color]}`} />
                      <p className="text-sm font-semibold text-slate-900 dark:text-slate-100 truncate">
                        {evt.title}
                      </p>
                    </div>
                    <p className="mt-1 flex items-center gap-1.5 text-xs font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                      <Clock className="w-3 h-3" />
                      <span>
                        {evt.startTime} – {evt.endTime}
                      </span>
                    </p>
                    {evt.location && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        <MapPin className="w-3 h-3 shrink-0" />
                        <span className="truncate">{evt.location}</span>
                      </p>
                    )}
                    {evt.attendees.length > 0 && (
                      <p className="mt-0.5 flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 truncate">
                        <Users className="w-3 h-3 shrink-0" />
                        <span className="truncate">{evt.attendees.join(', ')}</span>
                      </p>
                    )}
                  </button>
                ))}
              </div>
            )}
          </div>

          <div className="bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-5">
            <h2 className="font-display text-sm font-semibold text-slate-900 dark:text-slate-100 pb-3 border-b border-slate-200 dark:border-slate-800">
              Upcoming Agenda
            </h2>
            {upcomingEvents.length === 0 ? (
              <p className="py-4 text-xs text-slate-500 dark:text-slate-400">
                Your upcoming schedule is clear.
              </p>
            ) : (
              <div className="divide-y divide-slate-100 dark:divide-slate-800">
                {upcomingEvents.map((evt) => (
                  <button
                    key={evt.id}
                    type="button"
                    onClick={() => openEdit(evt)}
                    className="w-full py-2.5 flex items-center justify-between gap-3 text-left hover:opacity-80"
                  >
                    <div className="min-w-0">
                      <p className="text-xs font-medium text-slate-900 dark:text-slate-100 truncate">
                        {evt.title}
                      </p>
                      <p className="text-[11px] font-mono text-slate-500 dark:text-slate-400 tabular-nums">
                        {evt.date} · {evt.startTime}
                      </p>
                    </div>
                  </button>
                ))}
              </div>
            )}
          </div>
        </div>
      </div>

      {/* Create / Edit Event Modal */}
      {showModal && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/50 p-4">
          <div className="w-full max-w-md bg-white dark:bg-[#111827] border border-slate-200 dark:border-slate-800 rounded-xl p-6">
            <div className="flex items-center justify-between">
              <h3 className="font-display text-base font-semibold text-slate-900 dark:text-slate-100">
                {editing ? 'Edit Event' : 'Schedule Event'}
              </h3>
              <button
                type="button"
                onClick={() => setShowModal(false)}
                className="p-1 rounded-md text-slate-500 hover:bg-slate-100 dark:hover:bg-slate-800"
              >
                <X className="w-4 h-4" />
              </button>
            </div>
            <form onSubmit={(e) => void handleSave(e)} className="mt-4 space-y-3.5">
              <input
                type="text"
                required
                value={title}
                onChange={(e) => setTitle(e.target.value)}
                placeholder="Event title"
                maxLength={140}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <div className="grid grid-cols-3 gap-2">
                <input
                  type="date"
                  required
                  value={date}
                  onChange={(e) => setDate(e.target.value)}
                  className="col-span-3 sm:col-span-1 rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <input
                  type="time"
                  required
                  value={startTime}
                  onChange={(e) => setStartTime(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
                <input
                  type="time"
                  required
                  value={endTime}
                  onChange={(e) => setEndTime(e.target.value)}
                  className="rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-2.5 py-2 text-xs font-mono text-slate-900 dark:text-slate-100"
                />
              </div>
              <input
                type="text"
                value={location}
                onChange={(e) => setLocation(e.target.value)}
                placeholder="Location or video link"
                maxLength={180}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <input
                type="text"
                value={attendeesStr}
                onChange={(e) => setAttendeesStr(e.target.value)}
                placeholder="Attendees (comma-separated emails)"
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <textarea
                value={description}
                onChange={(e) => setDescription(e.target.value)}
                placeholder="Notes or agenda"
                rows={3}
                maxLength={800}
                className="w-full rounded-lg border border-slate-200 dark:border-slate-700 bg-white dark:bg-slate-900 px-3 py-2 text-sm text-slate-900 dark:text-slate-100"
              />
              <div className="flex items-center gap-3 text-xs text-slate-600 dark:text-slate-300">
                <span>Color:</span>
                {(['cobalt', 'emerald', 'amber', 'slate'] as const).map((c) => (
                  <button
                    key={c}
                    type="button"
                    onClick={() => setColor(c)}
                    className={`px-2 py-1 rounded-md border capitalize ${
                      color === c
                        ? 'border-[#0F4C81] dark:border-sky-400 text-slate-900 dark:text-white font-medium'
                        : 'border-slate-200 dark:border-slate-700'
                    }`}
                  >
                    {c}
                  </button>
                ))}
              </div>
              <div className="pt-2 flex items-center justify-between gap-2">
                {editing ? (
                  <button
                    type="button"
                    onClick={() => void handleDelete(editing.id)}
                    className="inline-flex items-center gap-1.5 text-xs text-red-700 dark:text-red-400 hover:underline"
                  >
                    <Trash2 className="w-3.5 h-3.5" />
                    <span>Delete</span>
                  </button>
                ) : (
                  <span />
                )}
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => setShowModal(false)}
                    className="px-3.5 py-2 rounded-lg text-xs font-medium text-slate-600 dark:text-slate-300 hover:bg-slate-100 dark:hover:bg-slate-800"
                  >
                    Cancel
                  </button>
                  <button
                    type="submit"
                    disabled={saving}
                    className="px-4 py-2 rounded-lg bg-[#0F4C81] dark:bg-sky-600 text-white text-xs font-semibold hover:opacity-95 disabled:opacity-60"
                  >
                    {saving ? 'Saving…' : 'Save Event'}
                  </button>
                </div>
              </div>
            </form>
          </div>
        </div>
      )}
    </div>
  );
};
