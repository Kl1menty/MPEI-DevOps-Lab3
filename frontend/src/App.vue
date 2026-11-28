<script setup>
import { computed, nextTick, onBeforeUnmount, onMounted, ref } from 'vue'
import EventManager from './EventManager.vue'
import { buildHeatmap, days, eventCount, fetchEventSlots, formatHour, monthLabel } from './events'
import { clampChalk, newChalkLayout, readChalkLayout, saveChalkLayout } from './chalk'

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
const chalkLayer = ref(null)
const editingChalk = ref(false)
const chalkLayout = ref(readChalkLayout())
const selectedChalkId = ref(chalkLayout.value[0].id)
const chalkSaveFailed = ref(false)
const selectedChalk = computed(() => chalkLayout.value.find(character => character.id === selectedChalkId.value))
let chalkDrag

const months = computed(() => Array.from(new Set(slots.value.map(({ month }) => month))).sort().reverse())
const heatmap = computed(() => buildHeatmap(slots.value, activeMonth.value))

async function loadEvents() {
  request?.abort()
  const controller = new AbortController()
  request = controller
  loading.value = true
  error.value = false

  try {
    const events = await fetchEventSlots(controller.signal)
    if (request === controller) {
      slots.value = events
      if (activeMonth.value && !months.value.includes(activeMonth.value)) activeMonth.value = ''
    }
  } catch (failure) {
    if (request === controller && failure.name !== 'AbortError') error.value = true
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

function toggleChalkEditor() {
  editingChalk.value = !editingChalk.value
  closeTooltip()
}

function persistChalk() {
  chalkSaveFailed.value = !saveChalkLayout(chalkLayout.value)
}

function resetChalk() {
  chalkLayout.value = newChalkLayout()
  persistChalk()
}

function startChalkDrag(event, character) {
  if (!editingChalk.value || !event.isPrimary || event.button !== 0) return
  selectedChalkId.value = character.id
  event.currentTarget.focus({ preventScroll: true })
  event.currentTarget.setPointerCapture(event.pointerId)
  const rect = chalkLayer.value.getBoundingClientRect()
  chalkDrag = {
    id: character.id,
    pointerId: event.pointerId,
    offsetX: character.x - (100 * (event.clientX - rect.left)) / rect.width,
    offsetY: character.y - (100 * (event.clientY - rect.top)) / rect.height,
  }
}

function updateChalkDrag(event, character) {
  if (chalkDrag?.pointerId !== event.pointerId || chalkDrag.id !== character.id) return
  const rect = chalkLayer.value.getBoundingClientRect()
  character.x = clampChalk((100 * (event.clientX - rect.left)) / rect.width + chalkDrag.offsetX, 0, 100)
  character.y = clampChalk((100 * (event.clientY - rect.top)) / rect.height + chalkDrag.offsetY, 0, 100)
}

function finishChalkDrag(event) {
  if (chalkDrag?.pointerId !== event.pointerId) return
  chalkDrag = null
  persistChalk()
}

function moveChalkByKey(event, character) {
  const direction = moves[event.key]
  if (!editingChalk.value || !direction) return
  event.preventDefault()
  selectedChalkId.value = character.id
  const distance = event.shiftKey ? 5 : 1
  character.x = clampChalk(character.x + direction[1] * distance, 0, 100)
  character.y = clampChalk(character.y + direction[0] * distance, 0, 100)
  persistChalk()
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
    <div ref="chalkLayer" class="chalk-layer" :class="{ 'chalk-layer-editing': editingChalk }" :aria-hidden="!editingChalk">
      <button
        v-for="character in chalkLayout"
        :key="character.id"
        type="button"
        class="chalk-character"
        :class="[`chalk-${character.id}`, { 'chalk-selected': selectedChalkId === character.id }]"
        :style="{ left: `${character.x}%`, top: `${character.y}%`, width: `${character.size}%`, '--chalk-angle': `${character.angle}deg`, '--chalk-opacity': character.opacity / 100 }"
        :aria-label="character.name"
        :aria-pressed="selectedChalkId === character.id"
        :tabindex="editingChalk ? 0 : -1"
        @click="selectedChalkId = character.id"
        @pointerdown="startChalkDrag($event, character)"
        @pointermove="updateChalkDrag($event, character)"
        @pointerup="finishChalkDrag"
        @pointercancel="finishChalkDrag"
        @lostpointercapture="finishChalkDrag"
        @keydown="moveChalkByKey($event, character)"
      >
        <span class="chalk-art" aria-hidden="true"></span>
      </button>
    </div>
    <section class="sidebar" :inert="editingChalk" aria-labelledby="title">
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

    <section class="map-pane" :inert="editingChalk" aria-label="Тепловая карта" :aria-busy="loading" @scroll="closeTooltip">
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

  <EventManager :events="slots" :month="activeMonth" :loading="loading" :load-error="error" @opened="closeTooltip" @refresh="loadEvents" />

  <div class="chalk-editor">
    <section v-if="editingChalk" id="chalk-settings" class="chalk-settings" aria-label="Настройки фона">
      <label class="chalk-choice">Персонаж
        <select v-model="selectedChalkId">
          <option v-for="character in chalkLayout" :key="character.id" :value="character.id">{{ character.name }}</option>
        </select>
      </label>
      <label class="chalk-slider">Размер
        <input v-model.number="selectedChalk.size" type="range" min="10" max="55" @change="persistChalk" />
      </label>
      <label class="chalk-slider">Наклон
        <input v-model.number="selectedChalk.angle" type="range" min="-180" max="180" @change="persistChalk" />
      </label>
      <label class="chalk-slider">Прозрачность
        <input v-model.number="selectedChalk.opacity" type="range" min="10" max="100" @change="persistChalk" />
      </label>
      <p v-if="chalkSaveFailed" class="chalk-message" role="status">Браузер не сохранил позиции.</p>
      <button type="button" class="chalk-reset" @click="resetChalk">Вернуть исходные позиции</button>
    </section>
    <button type="button" class="chalk-toggle" :aria-expanded="editingChalk" :aria-controls="editingChalk ? 'chalk-settings' : undefined" @click="toggleChalkEditor">
      {{ editingChalk ? 'Готово' : 'Редактировать фон' }}
    </button>
  </div>
</template>
