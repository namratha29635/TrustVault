function pad2(n) {
  return String(n).padStart(2, '0');
}

function formatLocalDate(date) {
  return `${date.getFullYear()}-${pad2(date.getMonth() + 1)}-${pad2(date.getDate())}`;
}

function formatLocalDateTime(date) {
  return `${formatLocalDate(date)}T${pad2(date.getHours())}:${pad2(date.getMinutes())}`;
}

export function isoToLocalDeadline(isoValue) {
  if (!isoValue) return '';
  const dt = new Date(isoValue);
  if (Number.isNaN(dt.getTime())) return '';
  return formatLocalDateTime(dt);
}

export function parseDeadlineToIso(value, emptyValue = null) {
  const raw = typeof value === 'string' ? value.trim() : '';
  if (!raw) return emptyValue;

  const dateOnlyMatch = /^(\d{4})-(\d{2})-(\d{2})$/.exec(raw);
  if (dateOnlyMatch) {
    const [, y, m, d] = dateOnlyMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), 23, 59, 0, 0);
    if (Number.isNaN(dt.getTime())) {
      throw new Error('Please choose a valid deadline date.');
    }
    return dt.toISOString();
  }

  const localDtMatch = /^(\d{4})-(\d{2})-(\d{2})T(\d{2}):(\d{2})/.exec(raw);
  if (localDtMatch) {
    const [, y, m, d, hh, mm] = localDtMatch;
    const dt = new Date(Number(y), Number(m) - 1, Number(d), Number(hh), Number(mm), 0, 0);
    if (Number.isNaN(dt.getTime())) {
      throw new Error('Please choose a valid deadline date and time.');
    }
    return dt.toISOString();
  }

  const fallback = new Date(raw);
  if (Number.isNaN(fallback.getTime())) {
    throw new Error('Please choose a valid deadline date and time.');
  }
  return fallback.toISOString();
}

function addDaysAtHour(days, hour, minute = 0) {
  const target = new Date();
  target.setDate(target.getDate() + days);
  target.setHours(hour, minute, 0, 0);
  return formatLocalDateTime(target);
}

export default function DeadlinePicker({
  id,
  value = '',
  onChange,
  compact = false,
  title = 'Optional deadline',
  style,
}) {
  const raw = typeof value === 'string' ? value.trim() : '';
  const [datePartRaw, timePartRaw] = raw.includes('T') ? raw.split('T') : [raw, ''];
  const datePart = /^\d{4}-\d{2}-\d{2}$/.test(datePartRaw) ? datePartRaw : '';
  const timePart = /^\d{2}:\d{2}/.test(timePartRaw) ? timePartRaw.slice(0, 5) : '';

  function handleDateChange(nextDate) {
    if (!nextDate) {
      onChange('');
      return;
    }
    onChange(`${nextDate}T${timePart || '23:59'}`);
  }

  function handleTimeChange(nextTime) {
    if (!nextTime) {
      onChange(datePart ? `${datePart}T23:59` : '');
      return;
    }
    onChange(`${datePart || formatLocalDate(new Date())}T${nextTime}`);
  }

  return (
    <div
      style={{
        display: 'flex',
        flexDirection: 'column',
        gap: 6,
        ...style,
      }}
      title={title}
    >
      <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
        <input
          id={id}
          type="date"
          className="input"
          min="2020-01-01"
          max="2099-12-31"
          aria-label="Deadline date"
          value={datePart}
          onChange={(e) => handleDateChange(e.target.value)}
          style={{ flex: '1 1 140px', minWidth: 135 }}
        />
        <input
          id={id ? `${id}-time` : undefined}
          type="time"
          className="input"
          aria-label="Deadline time"
          value={timePart}
          onChange={(e) => handleTimeChange(e.target.value)}
          style={{ flex: '0 1 125px', minWidth: 112 }}
        />
        {(datePart || timePart) && (
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onChange('')}
            title="Clear deadline"
          >
            Clear
          </button>
        )}
      </div>

      {!compact && (
        <div style={{ display: 'flex', gap: 6, flexWrap: 'wrap' }}>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onChange(addDaysAtHour(1, 17, 0))}
          >
            Tomorrow 5 PM
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onChange(addDaysAtHour(3, 18, 0))}
          >
            +3 Days
          </button>
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            onClick={() => onChange(addDaysAtHour(7, 18, 0))}
          >
            +1 Week
          </button>
        </div>
      )}
    </div>
  );
}
