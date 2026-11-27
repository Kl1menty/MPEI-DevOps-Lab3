<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import { buildHeatmap, days, eventCount, fetchEventSlots, formatHour, monthLabel } from './events'

const visibleHours = new Set([0, 6, 12, 18, 23])
const moves = { ArrowUp: [-1, 0], ArrowDown: [1, 0], ArrowLeft: [0, -1], ArrowRight: [0, 1] }
const activeMonth = ref('')
const slots = ref([])
const loading = ref(true)
const error = ref(false)
const tooltip = ref(null)
const pinned = ref(false)
const keyboardCell = ref([0, 0])
let request

const months = computed(() => Array.from(new Set(slots.value.map(({ month }) => month))).sort().reverse())
const heatmap = computed(() => buildHeatmap(slots.value, activeMonth.value))

async function loadEvents() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = false

  try {
    slots.value = await fetchEventSlots(controller.signal)
  } catch (failure) {
    if (failure.name !== 'AbortError') error.value = true
  } finally {
    if (request === controller) loading.value = false
  }
}

function intensity(count) {
  return count === 0 ? 0 : Math.ceil((count / heatmap.value.max) * 4)
}

function showTooltip(target, hour, day) {
  const box = target.getBoundingClientRect()
  const width = Math.min(178, window.innerWidth - 24)
  const left = Math.max(12, Math.min(box.left + box.width / 2 + 12, window.innerWidth - width - 12))
  const below = box.top < 88
  tooltip.value = { hour, day, left, below, top: below ? box.bottom + 8 : box.top - 12 }
}

function inspectCell(event, hour, day) {
  if (loading.value || error.value || pinned.value) return
  showTooltip(event.currentTarget, hour, day)
}

function focusCell(event, hour, day) {
  keyboardCell.value = [hour, day]
  if (event.currentTarget.matches(':focus-visible')) inspectCell(event, hour, day)
}

function selectCell(event, hour, day) {
  if (loading.value || error.value) return
  if (pinned.value && tooltip.value?.hour === hour && tooltip.value?.day === day) {
    closeTooltip()
    return
  }

  pinned.value = true
  showTooltip(event.currentTarget, hour, day)
}

function hideTooltip() {
  if (!pinned.value) tooltip.value = null
}

function closeTooltip() {
  pinned.value = false
  tooltip.value = null
}

async function moveFocus(event, hour, day) {
  const change = moves[event.key]
  if (!change) return

  event.preventDefault()
  const nextHour = Math.max(0, Math.min(23, hour + change[0]))
  const nextDay = Math.max(0, Math.min(6, day + change[1]))
  closeTooltip()
  keyboardCell.value = [nextHour, nextDay]
  await nextTick()
  const target = document.getElementById(`slot-${nextHour}-${nextDay}`)
  target?.focus()
  if (target && !loading.value && !error.value) showTooltip(target, nextHour, nextDay)
}

onMounted(loadEvents)
onBeforeUnmount(() => request?.abort())
</script>

<template>
  <main class="poster" @keydown.esc="closeTooltip" @click.self="closeTooltip">
    <section class="sidebar" aria-labelledby="title">
      <header class="masthead">
        <h1 id="title"><span>Город</span><span>по часам</span></h1>
        <p>События Москвы</p>
      </header>

      <div class="filter-area">
        <label class="date-control">
          <span class="sr-only">Месяц начала событий по московскому времени</span>
          <select v-model="activeMonth" :disabled="loading || error" @change="closeTooltip">
            <option value="">Все даты</option>
            <option v-for="month in months" :key="month" :value="month">{{ monthLabel(month) }}</option>
          </select>
        </label>

        <div class="feedback" aria-live="polite">
          <p v-if="loading">Загружаем события…</p>
          <template v-else-if="error">
            <p>Не удалось загрузить события.</p>
            <button class="retry" type="button" @click="loadEvents">Повторить</button>
          </template>
          <p v-else-if="slots.length === 0">В каталоге пока нет событий.</p>
        </div>
      </div>

      <div class="legend" aria-label="Меньше и больше событий">
        <span>Меньше</span>
        <i class="swatch tone-0" aria-hidden="true"></i>
        <i class="swatch tone-2" aria-hidden="true"></i>
        <i class="swatch tone-4" aria-hidden="true"></i>
        <span>Больше</span>
      </div>
    </section>

    <section class="map-pane" aria-label="Тепловая карта" :aria-busy="loading" @scroll="closeTooltip">
      <table class="heatmap">
        <caption class="sr-only">Количество событий по дням недели и часам начала по московскому времени</caption>
        <colgroup><col class="time-column" /><col span="7" /></colgroup>
        <thead>
          <tr>
            <th scope="col"><span class="sr-only">Время (МСК)</span></th>
            <th v-for="day in days" :key="day.short" scope="col" :aria-label="day.full">{{ day.short }}</th>
          </tr>
        </thead>
        <tbody>
          <tr v-for="(row, hour) in heatmap.cells" :key="hour">
            <th scope="row"><span :class="{ 'sr-only': !visibleHours.has(hour) }">{{ formatHour(hour) }}</span></th>
            <td v-for="(count, day) in row" :key="day">
              <button
                :id="`slot-${hour}-${day}`"
                class="cell"
                type="button"
                :disabled="loading || error"
                :tabindex="keyboardCell[0] === hour && keyboardCell[1] === day ? 0 : -1"
                :aria-label="`${days[day].full}, ${formatHour(hour)} — ${eventCount(count)}`"
                :class="{ 'cell-active': tooltip?.hour === hour && tooltip?.day === day }"
                @pointerenter="inspectCell($event, hour, day)"
                @pointerleave="hideTooltip"
                @focus="focusCell($event, hour, day)"
                @blur="hideTooltip"
                @click="selectCell($event, hour, day)"
                @keydown="moveFocus($event, hour, day)"
              >
                <span class="cell-mark" :class="`tone-${intensity(count)}`" aria-hidden="true"></span>
              </button>
            </td>
          </tr>
        </tbody>
      </table>
    </section>

    <Teleport to="body">
      <div
        v-if="tooltip"
        class="tooltip"
        :class="{ 'tooltip-below': tooltip.below }"
        :style="{ left: `${tooltip.left}px`, top: `${tooltip.top}px` }"
        aria-hidden="true"
      >
        <span>{{ days[tooltip.day].short }}, {{ formatHour(tooltip.hour) }}</span>
        <span>{{ eventCount(heatmap.cells[tooltip.hour][tooltip.day]) }}</span>
      </div>
    </Teleport>
  </main>
</template>
