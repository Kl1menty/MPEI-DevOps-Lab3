export const days = [
  { short: 'Пн', full: 'Понедельник' },
  { short: 'Вт', full: 'Вторник' },
  { short: 'Ср', full: 'Среда' },
  { short: 'Чт', full: 'Четверг' },
  { short: 'Пт', full: 'Пятница' },
  { short: 'Сб', full: 'Суббота' },
  { short: 'Вс', full: 'Воскресенье' },
]

const DAY_INDEX = { Mon: 0, Tue: 1, Wed: 2, Thu: 3, Fri: 4, Sat: 5, Sun: 6 }
const moscowTime = new Intl.DateTimeFormat('en-GB', {
  timeZone: 'Europe/Moscow',
  year: 'numeric',
  month: '2-digit',
  weekday: 'short',
  hour: '2-digit',
  hourCycle: 'h23',
})
const monthName = new Intl.DateTimeFormat('ru', {
  timeZone: 'UTC',
  month: 'long',
  year: 'numeric',
})
const eventPlural = new Intl.PluralRules('ru')
const eventForms = { one: 'событие', few: 'события', many: 'событий', other: 'события' }

export function formatHour(hour) {
  return `${String(hour).padStart(2, '0')}:00`
}

export function eventCount(count) {
  return `${count} ${eventForms[eventPlural.select(count)]}`
}

export function monthLabel(month) {
  const label = monthName.format(new Date(`${month}-01T00:00:00Z`))
  return label.charAt(0).toUpperCase() + label.slice(1)
}

function toMoscowSlot(event) {
  const start = new Date(event.starts_at)
  if (Number.isNaN(start.getTime())) {
    throw new Error('Invalid event start time')
  }

  const parts = Object.fromEntries(moscowTime.formatToParts(start).map(({ type, value }) => [type, value]))
  return { month: `${parts.year}-${parts.month}`, hour: Number(parts.hour), day: DAY_INDEX[parts.weekday] }
}

export async function fetchEventSlots(signal) {
  const pageSize = 100
  const events = new Map()

  for (let page = 1; ; page += 1) {
    const query = new URLSearchParams({ page, page_size: pageSize, sort: 'starts_at' })
    const response = await fetch(`/api/v1/events?${query}`, { signal })
    if (!response.ok) throw new Error(`HTTP ${response.status}`)

    const { data, meta } = await response.json()
    if (!Array.isArray(data) || !Number.isInteger(meta?.total) || meta.total < 0) {
      throw new Error('Invalid event page')
    }

    for (const event of data) events.set(event.id, toMoscowSlot(event))
    if (data.length === 0 || page * pageSize >= meta.total) break
  }

  return Array.from(events.values())
}

export function buildHeatmap(slots, month) {
  const cells = Array.from({ length: 24 }, () => Array(7).fill(0))
  let max = 0

  for (const slot of slots) {
    if (month && slot.month !== month) continue
    const count = ++cells[slot.hour][slot.day]
    max = Math.max(max, count)
  }

  return { cells, max }
}
